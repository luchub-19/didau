"""T-95: `ValhallaEstimator` (mock httpx: thành công, timeout, 403, ô rỗng) + `DbCachedEstimator` (kho giả trong RAM).

Mã test theo `docs/phase7/ALGORITHMS.md` §8: VAL-xx. Không test nào gọi mạng thật (MockTransport).
"""

import asyncio
import json
import math
from collections.abc import Sequence

import httpx
import pytest

from app.config import Settings
from app.core import algo_config as cfg
from app.domain.patterns.itinerary.travel import (
    NO_ROUTE,
    CachedEstimator,
    CachedLeg,
    DbCachedEstimator,
    FetchStats,
    HaversineTravelEstimator,
    ILegStore,
    TravelSource,
    ValhallaEstimator,
    coord_key,
    get_travel_estimator,
    minutes_for_km,
    plan_matrix_blocks,
    reset_travel_estimator,
)

A = (10.7725, 106.6980)  # Bến Thành
B = (10.7798, 106.6992)  # Nhà thờ
C = (10.7290, 106.7180)  # Phú Mỹ Hưng
D = (10.8015, 106.6186)


@pytest.fixture(autouse=True)
def _fresh_singleton():
    reset_travel_estimator()
    yield
    reset_travel_estimator()


def km_of(a, b) -> float:
    """Km giả định của Valhalla: khác ước lượng và KHÔNG đối xứng (đường một chiều)."""
    return round(abs(a[0] - b[0]) * 200 + abs(a[1] - b[1]) * 100 + (0.5 if a < b else 0.7), 3)


class FakeValhalla:
    """MockTransport: `/sources_to_targets` trả km_of (định dạng mặc định hoặc gọn), `/route` trả shape giả."""

    def __init__(
        self,
        status: int = 200,
        delay: float = 0.0,
        exc: Exception | None = None,
        empty: set[tuple[int, int]] | None = None,
        concise: bool = False,
        route_status: int = 200,
        stadia: bool = False,
        null_points: set[str] | None = None,
        no_route_points: set[str] | None = None,
    ) -> None:
        self.stadia = stadia
        self.null_points = null_points or set()  # khoá điểm "xa đường": mọi ô vào/ra trả `distance: null`
        # khoá điểm không có đường: `/route` chạm điểm này trả 400 + error_code 442 như Valhalla (R7)
        self.no_route_points = no_route_points or set()
        self.status, self.delay, self.exc = status, delay, exc
        self.empty = empty or set()
        self.concise = concise
        self.route_status = route_status
        self.requests: list[httpx.Request] = []

    def bodies(self, path: str) -> list[dict]:
        return [json.loads(r.content) for r in self.requests if r.url.path == path]

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.exc:
            raise self.exc
        body = json.loads(request.content)
        if request.url.path in ("/route", "/route/v1"):
            if self.route_status != 200:
                return httpx.Response(self.route_status, json={"error": "x"})
            a, b = ((loc["lat"], loc["lon"]) for loc in body["locations"])
            if {coord_key(a), coord_key(b)} & self.no_route_points:
                return httpx.Response(
                    400, json={"error_code": 442, "error": "No path could be found for input", "status_code": 400}
                )
            return httpx.Response(
                200,
                json={
                    "trip": {
                        "legs": [{"shape": f"shape:{coord_key(a)}>{coord_key(b)}", "summary": {}}],
                        "summary": {"length": km_of(a, b) + 0.05, "time": 600},
                        "status": 0,
                    }
                },
            )
        if self.status != 200:
            return httpx.Response(self.status, json={"error": "Forbidden"})
        srcs = [(x["lat"], x["lon"]) for x in body["sources"]]
        dsts = [(x["lat"], x["lon"]) for x in body["targets"]]
        nulls = {
            (i, j)
            for i, s in enumerate(srcs)
            for j, t in enumerate(dsts)
            if coord_key(s) in self.null_points or coord_key(t) in self.null_points
        } | self.empty
        if self.concise:
            dist = [
                [None if (i, j) in nulls else km_of(s, t) for j, t in enumerate(dsts)]
                for i, s in enumerate(srcs)
            ]
            return httpx.Response(200, json={"sources_to_targets": {"distances": dist, "durations": dist}})
        rows = [
            [
                {
                    "from_index": i,
                    "to_index": j,
                    "distance": None if (i, j) in nulls else km_of(s, t),
                    "time": None if (i, j) in nulls else 300,
                }
                for j, t in enumerate(dsts)
            ]
            for i, s in enumerate(srcs)
        ]
        return httpx.Response(200, json={"sources_to_targets": rows, "units": "kilometers"})

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self))


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


def valhalla(fake: FakeValhalla, **kw) -> ValhallaEstimator:
    return ValhallaEstimator("http://valhalla.test/", "secret-key", client=fake.client(), **kw)


class MemStore(ILegStore):
    """Kho giả: dict trong RAM, đếm số lần đọc; `fail=True` ném lỗi như DB sập."""

    def __init__(self, fail: bool = False) -> None:
        self.rows: dict[tuple[str, str], CachedLeg] = {}
        self.reads = 0
        self.fail = fail

    async def get_many(self, keys: Sequence[tuple[str, str]]):
        self.reads += 1
        if self.fail:
            raise RuntimeError("db down")
        return {k: self.rows[k] for k in keys if k in self.rows}

    async def save_legs(self, legs):
        if self.fail:
            raise RuntimeError("db down")
        for cl in legs:
            old = self.rows.get((cl.from_key, cl.to_key))
            self.rows[(cl.from_key, cl.to_key)] = CachedLeg(
                cl.from_key, cl.to_key, cl.distance_km, old.shape if old else None, cl.source
            )

    async def save_shapes(self, legs):
        if self.fail:
            raise RuntimeError("db down")
        for cl in legs:
            old = self.rows.get((cl.from_key, cl.to_key))
            km = old.distance_km if old else cl.distance_km
            self.rows[(cl.from_key, cl.to_key)] = CachedLeg(cl.from_key, cl.to_key, km, cl.shape, cl.source)


# ── Hàm phụ ─────────────────────────────────────────────────────────────────────────────────────────
def test_val01_minutes_for_km_and_coord_key():
    assert minutes_for_km(0) == 0
    assert minutes_for_km(25.0) == 60  # đúng bội vận tốc: không nhảy +1 vì float
    assert minutes_for_km(1.0) == math.ceil(1.0 / cfg.MOTORBIKE_KMH * 60)
    assert coord_key((10.77254, 106.69804)) == "10.7725,106.6980"
    assert coord_key((10.77256, 106.69806)) == "10.7726,106.6981"  # làm tròn 4 số (~11 m)


# ── ValhallaEstimator ───────────────────────────────────────────────────────────────────────────────
async def test_val02_matrix_success_request_shape_and_parsing():
    fake = FakeValhalla()
    m = await valhalla(fake).amatrix([A, B], [C, D])
    (req,) = fake.requests
    assert str(req.url) == "http://valhalla.test/sources_to_targets"
    assert req.headers["X-Route-Key"] == "secret-key"
    body = json.loads(req.content)
    assert body["costing"] == "motor_scooter" and body["units"] == "kilometers"
    assert body["sources"] == [{"lat": A[0], "lon": A[1]}, {"lat": B[0], "lon": B[1]}]
    assert body["targets"] == [{"lat": C[0], "lon": C[1]}, {"lat": D[0], "lon": D[1]}]
    for i, o in enumerate([A, B]):
        for j, d in enumerate([C, D]):
            leg = m[i][j]
            assert leg.source is TravelSource.VALHALLA
            assert leg.distance_km == km_of(o, d)
            assert leg.minutes == math.ceil(km_of(o, d) / cfg.MOTORBIKE_KMH * 60)


async def test_val03_concise_format_is_parsed_too():
    m = await valhalla(FakeValhalla(concise=True, empty={(0, 1)})).amatrix([A], [C, D])
    assert m[0][0].source is TravelSource.VALHALLA and m[0][0].distance_km == km_of(A, C)
    assert m[0][1].source is TravelSource.ESTIMATE


async def test_val04_empty_cell_falls_back_for_that_cell_only():
    m = await valhalla(FakeValhalla(empty={(1, 0)})).amatrix([A, B], [C])
    assert m[0][0].source is TravelSource.VALHALLA
    assert m[1][0] == HaversineTravelEstimator().leg(B, C)


async def test_val05_403_falls_back_and_no_key_header_when_key_empty():
    fake = FakeValhalla(status=403)
    est = ValhallaEstimator("http://valhalla.test", "", client=fake.client())
    m = await est.amatrix([A], [C])
    assert m[0][0] == HaversineTravelEstimator().leg(A, C)
    assert "X-Route-Key" not in fake.requests[0].headers


async def test_val06_timeout_falls_back_then_cooldown_skips_network():
    clock = Clock()
    fake = FakeValhalla(delay=0.2)
    est = valhalla(fake, timeout_s=0.01, cooldown_s=60, clock=clock)
    m = await est.amatrix([A, B], [C])
    assert [r[0].source for r in m] == [TravelSource.ESTIMATE] * 2
    assert len(fake.requests) == 1
    # Đang nghỉ: không gọi mạng nữa (PC tắt thì request không phải chờ timeout mãi)
    await est.amatrix([A], [C])
    assert await est.aroute(A, C) is None
    assert len(fake.requests) == 1
    clock.t += 61
    fake.delay = 0.0
    assert (await est.amatrix([A], [C]))[0][0].source is TravelSource.VALHALLA
    assert len(fake.requests) == 2


async def test_val07_connection_error_and_garbage_json_fall_back():
    m = await valhalla(FakeValhalla(exc=httpx.ConnectError("x"))).amatrix([A], [C])
    assert m[0][0].source is TravelSource.ESTIMATE
    assert ValhallaEstimator._parse_matrix("oops", 1, 1) == []
    assert ValhallaEstimator._parse_matrix([[{"from_index": 5, "to_index": 0, "distance": 1}]], 1, 1) == []
    assert ValhallaEstimator._parse_matrix([[{"distance": -1}], [{"distance": True}]], 2, 1) == []


async def test_val08_sync_leg_never_calls_network():
    fake = FakeValhalla()
    est = valhalla(fake)
    assert est.leg(A, C) == HaversineTravelEstimator().leg(A, C)
    assert est.matrix([A], [C])[0][0].source is TravelSource.ESTIMATE
    assert fake.requests == []


async def test_val09_route_returns_shape_and_km_or_none():
    fake = FakeValhalla()
    r = await valhalla(fake).aroute(A, C)
    assert r is not None and r.shape == f"shape:{coord_key(A)}>{coord_key(C)}"
    assert r.leg.source is TravelSource.VALHALLA and r.leg.distance_km == pytest.approx(km_of(A, C) + 0.05)
    body = fake.bodies("/route")[0]
    assert body["costing"] == "motor_scooter" and body["locations"][0] == {"lat": A[0], "lon": A[1]}
    assert await valhalla(FakeValhalla(route_status=400)).aroute(A, C) is None
    assert ValhallaEstimator._parse_route({"trip": {"legs": [{}], "summary": {"length": 1}}}) is None


async def test_val10_matrix_splits_requests_over_pair_limit(monkeypatch):
    monkeypatch.setattr(cfg, "VALHALLA_MAX_PAIRS", 4)
    fake = FakeValhalla()
    origins = [A, B, C, D, (10.75, 106.65)]
    m = await valhalla(fake).amatrix(origins, [A, C])
    assert [len(b["sources"]) for b in fake.bodies("/sources_to_targets")] == [2, 2, 1]
    assert all(m[i][j].distance_km == km_of(o, d) for i, o in enumerate(origins) for j, d in enumerate([A, C]))


# ── DbCachedEstimator ───────────────────────────────────────────────────────────────────────────────
def cached(fake: FakeValhalla | None = None, store: MemStore | None = None) -> DbCachedEstimator:
    return DbCachedEstimator(store or MemStore(), fetcher=valhalla(fake) if fake else None)


def k2(a, b) -> tuple[str, str]:
    return (coord_key(a), coord_key(b))


async def test_val11_amatrix_reads_cache_only_and_never_calls_network():
    fake = FakeValhalla()
    store = MemStore()
    store.rows[(coord_key(A), coord_key(C))] = CachedLeg(coord_key(A), coord_key(C), 9.0)
    est = cached(fake, store)
    m = await est.amatrix([A, B], [C])
    assert (m[0][0].distance_km, m[0][0].minutes, m[0][0].source) == (9.0, minutes_for_km(9.0), TravelSource.VALHALLA)
    assert m[1][0] == HaversineTravelEstimator().leg(B, C)  # ô thiếu → ước lượng, không chờ mạng
    assert fake.requests == []
    # Đã nạp vào RAM: lần sau không đọc DB, phần đồng bộ cũng thấy
    reads = store.reads
    await est.acached_matrix([A], [C])
    assert store.reads == reads and est.leg(A, C).distance_km == 9.0


def cells_asked(fake: FakeValhalla, path: str = "/sources_to_targets") -> list[tuple[str, str]]:
    """Mọi ô (khoá nguồn, khoá đích) đã gửi đi trong các yêu cầu ma trận, giữ cả ô lặp."""
    return [
        (coord_key((s["lat"], s["lon"])), coord_key((t["lat"], t["lon"])))
        for body in fake.bodies(path)
        for s in body["sources"]
        for t in body["targets"]
    ]


async def test_val12_warm_asks_exactly_the_missing_pairs():
    fake = FakeValhalla()
    store = MemStore()
    store.rows[(coord_key(A), coord_key(C))] = CachedLeg(coord_key(A), coord_key(C), 9.0)
    est = cached(fake, store)
    pairs = [(A, C), (C, A), (B, C), (C, B), (A, A), (C, C)]
    assert await est.warm(pairs) == 3  # (A,C) đã có; cặp trùng điểm bỏ qua
    # Thiếu (C,A), (C,B), (B,C) → hai khối đúng {C} × {A, B} và {B} × {C} (R3) thay vì hình chữ nhật bao 2 × 3
    assert sorted(cells_asked(fake)) == sorted([k2(C, A), k2(C, B), k2(B, C)])
    assert len(fake.bodies("/sources_to_targets")) == 2
    assert store.rows[(coord_key(C), coord_key(A))].distance_km == km_of(C, A)
    assert store.rows[(coord_key(A), coord_key(C))].distance_km == 9.0  # không ghi đè số đã có
    # Không đối xứng: đi và về là hai dòng khác nhau
    assert store.rows[(coord_key(B), coord_key(C))].distance_km != store.rows[(coord_key(C), coord_key(B))].distance_km
    assert await est.warm(pairs) == 0 and len(fake.requests) == 2  # đủ rồi: không gọi nữa


async def test_val13_warm_does_not_cache_errors_or_empty_cells():
    store = MemStore()
    assert await cached(FakeValhalla(status=403), store).warm([(A, C), (B, C)]) == 0
    assert store.rows == {}
    est = cached(FakeValhalla(empty={(1, 0)}), store)
    assert await est.warm([(A, C), (B, C)]) == 1
    assert set(store.rows) == {(coord_key(A), coord_key(C))}  # ô rỗng không ghi → lần sau thử lại


async def test_val14_without_url_is_read_only():
    store = MemStore()
    est = cached(None, store)
    assert not est.can_fetch
    assert await est.warm([(A, C)]) == 0
    (r,) = await est.routes([(A, C)])
    assert r.shape is None and r.leg.source is TravelSource.ESTIMATE


async def test_val15_routes_fetch_missing_shapes_keep_matrix_km_and_respect_limit():
    fake = FakeValhalla()
    store = MemStore()
    store.rows[(coord_key(A), coord_key(C))] = CachedLeg(coord_key(A), coord_key(C), 9.0)
    est = cached(fake, store)
    r1, r2 = await est.routes([(A, C), (C, A)])
    assert r1.shape == f"shape:{coord_key(A)}>{coord_key(C)}" and r1.leg.distance_km == 9.0  # km ma trận giữ nguyên
    assert r2.leg.distance_km == pytest.approx(km_of(C, A) + 0.05)  # chưa có dòng: km của /route
    assert store.rows[(coord_key(A), coord_key(C))].shape == r1.shape
    n = len(fake.requests)
    await est.routes([(A, C), (C, A)])
    assert len(fake.requests) == n  # có shape rồi: không gọi lại
    (r3, r4) = await est.routes([(B, D), (D, B)], limit=1)
    assert r3.shape is not None and r4.shape is None and r4.leg.source is TravelSource.ESTIMATE
    (r5,) = await est.routes([(B, C)], fetch=False)
    assert r5.shape is None and len(fake.requests) == n + 1


async def test_val16_route_failure_returns_estimate_and_writes_nothing():
    store = MemStore()
    (r,) = await cached(FakeValhalla(route_status=500), store).routes([(A, C)])
    assert r.shape is None and r.leg == HaversineTravelEstimator().leg(A, C)
    assert store.rows == {}


async def test_val17_store_failure_falls_back_to_estimate():
    est = cached(FakeValhalla(), MemStore(fail=True))
    m = await est.amatrix([A], [C])
    assert m[0][0].source is TravelSource.ESTIMATE
    assert await est.warm([(A, C)]) == 0  # ghi lỗi → không coi là đã lưu
    (r,) = await est.routes([(A, C)])
    assert r.shape is not None  # vẫn vẽ được, chỉ không lưu


async def test_val18_memory_limit_clears_then_reloads_from_store():
    store = MemStore()
    est = DbCachedEstimator(store, fetcher=valhalla(FakeValhalla()), memory_limit=2)
    await est.warm([(A, C), (C, A), (B, C)])
    assert len(est._mem) <= 2 and len(store.rows) == 3
    m = await est.amatrix([A, B], [C])
    assert all(r[0].source is TravelSource.VALHALLA for r in m)


# ── get_travel_estimator ────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def no_http(monkeypatch):
    def boom(*a, **k):
        raise AssertionError("cờ tắt nhưng vẫn dựng httpx.AsyncClient")

    monkeypatch.setattr(httpx.AsyncClient, "__init__", boom)


async def test_val19_default_provider_is_unchanged_and_never_calls_httpx(no_http):
    est = get_travel_estimator(Settings(_env_file=None))
    assert type(est) is HaversineTravelEstimator
    assert (await est.acached_matrix([A], [C])) == est.matrix([A], [C])
    est = get_travel_estimator(Settings(PLACES_PROVIDER="google", GOOGLE_MAPS_SERVER_KEY="k", _env_file=None))
    assert isinstance(est, CachedEstimator)  # Google giữ sau cờ cũ


def test_val20_valhalla_flag_builds_db_cached_estimator():
    s = Settings(
        ROUTING_PROVIDER="valhalla",
        VALHALLA_URL="http://pc.ts.net",
        VALHALLA_KEY="k",
        VALHALLA_TIMEOUT_S=2.5,
        PLACES_PROVIDER="google",
        GOOGLE_MAPS_SERVER_KEY="g",
        _env_file=None,
    )
    est = get_travel_estimator(s)
    assert isinstance(est, DbCachedEstimator) and est.can_fetch
    assert est.fetcher is not None and (est.fetcher.url, est.fetcher.key, est.fetcher.timeout_s) == ("http://pc.ts.net", "k", 2.5)
    assert get_travel_estimator(s) is est
    ro = get_travel_estimator(Settings(ROUTING_PROVIDER="Valhalla", _env_file=None))
    assert isinstance(ro, DbCachedEstimator) and not ro.can_fetch  # URL trống: chỉ đọc cache DB


# ── Flavor Stadia (R2, docs/ROUTING-PLAN.md) ────────────────────────────────────────────────────────
class Day:
    def __init__(self) -> None:
        from datetime import date

        self.d = date(2026, 12, 3)

    def __call__(self):
        return self.d


def stadia(fake: FakeValhalla, **kw) -> ValhallaEstimator:
    kw.setdefault("flavor", "stadia")
    return ValhallaEstimator("https://api.stadiamaps.test/", "stadia-secret", client=fake.client(), **kw)


async def test_val21_stadia_paths_and_auth_header_never_in_url():
    fake = FakeValhalla()
    est = stadia(fake)
    await est.amatrix([A, B], [C])
    route = await est.aroute(A, C)
    assert route is not None and route.leg.source is TravelSource.VALHALLA
    assert [r.url.path for r in fake.requests] == ["/matrix/v1", "/route/v1"]
    for r in fake.requests:
        assert r.headers["Authorization"] == "Stadia-Auth stadia-secret"
        assert "x-route-key" not in r.headers
        assert r.url.query == b"" and "stadia-secret" not in str(r.url)
    assert fake.bodies("/matrix/v1")[0]["costing"] == "motor_scooter"
    assert fake.bodies("/route/v1")[0]["costing"] == "motor_scooter"


async def test_val22_self_flavor_keeps_old_paths_and_header():
    fake = FakeValhalla()
    est = valhalla(fake)
    assert est.flavor == "self"
    await est.amatrix([A], [C])
    await est.aroute(A, C)
    assert [r.url.path for r in fake.requests] == ["/sources_to_targets", "/route"]
    for r in fake.requests:
        assert r.headers["X-Route-Key"] == "secret-key" and "authorization" not in r.headers
    assert est.credits_used_today == 0  # self không tính credit
    assert est.max_pairs == cfg.VALHALLA_MAX_PAIRS


async def test_val23_stadia_429_long_cooldown_then_no_network():
    clock = Clock()
    fake = FakeValhalla(status=429)
    est = stadia(fake, clock=clock, cooldown_s=60, cooldown_429_s=900)
    m = await est.amatrix([A], [C])
    assert m[0][0].source is TravelSource.ESTIMATE and len(fake.requests) == 1
    clock.t += 61  # quá cooldown thường nhưng chưa tới cooldown 429
    await est.amatrix([A], [C])
    assert await est.aroute(A, C) is None
    assert len(fake.requests) == 1
    clock.t += 900
    await est.amatrix([A], [C])
    assert len(fake.requests) == 2


async def test_val24_non_429_error_on_stadia_uses_short_cooldown():
    clock = Clock()
    fake = FakeValhalla(status=500)
    est = stadia(fake, clock=clock, cooldown_s=60, cooldown_429_s=900)
    await est.amatrix([A], [C])
    clock.t += 61
    await est.amatrix([A], [C])
    assert len(fake.requests) == 2


async def test_val25_self_flavor_429_keeps_short_cooldown():
    clock = Clock()
    fake = FakeValhalla(status=429)
    est = valhalla(fake, clock=clock, cooldown_s=60)
    await est.amatrix([A], [C])
    clock.t += 61
    await est.amatrix([A], [C])
    assert len(fake.requests) == 2


async def test_val26_daily_credit_cap_blocks_network_and_resets_next_day_vn():
    fake = FakeValhalla()
    day = Day()
    est = stadia(fake, daily_credits=45, today=day)
    # matrix 2×2 = 40 credit → vừa; route 20 → 60 > 45 ⇒ chặn
    m = await est.amatrix([A, B], [C, D])
    assert m[0][0].source is TravelSource.VALHALLA and est.credits_used_today == 40
    assert await est.aroute(A, C) is None
    assert len(fake.requests) == 1 and est.credits_used_today == 40
    # matrix 1×1 = 10 credit vẫn vừa (40 + 10 > 45? = 50 > 45 ⇒ không) → chặn, trả ước lượng
    m2 = await est.amatrix([A], [C])
    assert m2[0][0].source is TravelSource.ESTIMATE and len(fake.requests) == 1
    from datetime import timedelta

    day.d += timedelta(days=1)
    assert est.credits_used_today == 0
    assert await est.aroute(A, C) is not None
    assert est.credits_used_today == cfg.STADIA_ROUTE_CREDITS


async def test_val27_credit_counts_route_20_and_matrix_10_per_cell():
    fake = FakeValhalla()
    est = stadia(fake, daily_credits=10_000, today=Day())
    await est.amatrix([A, B, D], [A, C])  # 6 ô
    await est.aroute(A, C)
    assert est.credits_used_today == 6 * cfg.STADIA_MATRIX_CELL_CREDITS + cfg.STADIA_ROUTE_CREDITS == 80


async def test_val28_credit_cap_is_cleared_by_self_flavor_ignoring_daily_credits():
    fake = FakeValhalla()
    est = valhalla(fake, daily_credits=0)
    m = await est.amatrix([A], [C])
    assert m[0][0].source is TravelSource.VALHALLA


async def test_val29_stadia_matrix_30x30_split_in_requests_of_at_most_625_cells():
    fake = FakeValhalla()
    pts = [(10.70 + 0.003 * i, 106.60 + 0.002 * i) for i in range(30)]
    est = stadia(fake, daily_credits=100_000)
    m = await est.amatrix(pts, pts)
    sizes = [(len(b["sources"]), len(b["targets"])) for b in fake.bodies("/matrix/v1")]
    assert sizes == [(20, 30), (10, 30)] and all(r * c <= cfg.STADIA_MAX_PAIRS for r, c in sizes)
    assert all(m[i][j].distance_km == km_of(pts[i], pts[j]) for i in range(30) for j in range(30))
    assert est.credits_used_today == 900 * cfg.STADIA_MATRIX_CELL_CREDITS


async def test_val30_stadia_matrix_wider_than_cap_returns_estimates_without_network():
    fake = FakeValhalla()
    est = stadia(fake)
    pts = [(10.70 + 0.0001 * i, 106.60) for i in range(626)]
    m = await est.amatrix([A], pts)
    assert fake.requests == [] and m[0][0].source is TravelSource.ESTIMATE


async def test_val31_unknown_flavor_falls_back_to_self():
    est = ValhallaEstimator("http://x", flavor="nonsense")
    assert est.flavor == "self"
    assert ValhallaEstimator("http://x", flavor=" Stadia ").flavor == "stadia"


def test_val32_flavor_settings_reach_estimator_and_change_singleton():
    s = Settings(
        ROUTING_PROVIDER="valhalla",
        VALHALLA_URL="https://api.stadiamaps.com",
        VALHALLA_KEY="k",
        VALHALLA_FLAVOR="stadia",
        VALHALLA_DAILY_CREDITS=1234,
        VALHALLA_COOLDOWN_429_S=77,
        _env_file=None,
    )
    est = get_travel_estimator(s)
    f = est.fetcher
    assert (f.flavor, f.daily_credits, f.cooldown_429_s) == ("stadia", 1234, 77)
    assert get_travel_estimator(s) is est
    other = Settings(**{**s.model_dump(), "VALHALLA_FLAVOR": "self"}, _env_file=None)
    assert get_travel_estimator(other) is not est  # khoá singleton gồm biến mới
    for field, value in (("VALHALLA_DAILY_CREDITS", 999), ("VALHALLA_COOLDOWN_429_S", 5.0)):
        again = get_travel_estimator(Settings(**{**s.model_dump(), field: value}, _env_file=None))
        assert again is not est
        get_travel_estimator(s)
    assert Settings(_env_file=None).VALHALLA_FLAVOR == "self"


# ── Làm ấm tiết kiệm credit (R3, docs/ROUTING-PLAN.md D2) ───────────────────────────────────────────
def grid_pts(n: int, lat0: float, lng0: float) -> list[tuple[float, float]]:
    return [(round(lat0 + 0.0031 * i, 7), round(lng0 + 0.0017 * i, 7)) for i in range(n)]


def room_pairs(homes, places) -> list:
    """Đúng tập cặp `warm_room` gửi: nhà ↔ quán hai chiều + quán ↔ quán mọi cặp có hướng."""
    return [pair for h in homes for p in places for pair in ((h, p), (p, h))] + [
        (p, q) for p in places for q in places if p != q
    ]


HOMES5 = grid_pts(5, 10.80, 106.62)
PLACES10 = grid_pts(10, 10.75, 106.68)
NEW_PLACE = (10.7123456, 106.7345678)


def test_val33_plan_blocks_cover_exactly_the_pairs_within_cap():
    srcs = grid_pts(7, 10.70, 106.60)
    dsts = grid_pts(9, 10.85, 106.75)
    pairs = [(s, d) for i, s in enumerate(srcs) for j, d in enumerate(dsts) if (i + j) % 3 and i != 2]
    pairs += [(srcs[2], d) for d in dsts]  # một nguồn có tập đích khác hẳn
    pairs += pairs[:5] + [(A, A), ((10.77251, 106.69801), (10.77252, 106.69802))]  # lặp + trùng khoá: bỏ
    for cap in (4, 6, 625):
        blocks = plan_matrix_blocks(pairs, cap)
        asked = [k2(s, d) for ss, dd in blocks for s in ss for d in dd]
        assert len(asked) == len(set(asked))  # không cặp nào hỏi hai lần
        assert set(asked) == {k2(a, b) for a, b in pairs if coord_key(a) != coord_key(b)}  # không ô thừa
        assert all(len(ss) * len(dd) <= cap for ss, dd in blocks)
    # Trần Stadia: 30 nguồn cùng 30 đích ⇒ 20×30 + 10×30; một nguồn 700 đích ⇒ cắt cột 625 + 75
    sq = grid_pts(30, 10.70, 106.60)
    far = grid_pts(30, 10.90, 106.80)
    sizes = [(len(s), len(d)) for s, d in plan_matrix_blocks([(a, b) for a in sq for b in far], 625)]
    assert sizes == [(20, 30), (10, 30)]
    wide = [(A, (10.60 + 0.0002 * i, 106.50)) for i in range(700)]
    assert [(len(s), len(d)) for s, d in plan_matrix_blocks(wide, 625)] == [(1, 625), (1, 75)]


@pytest.mark.parametrize("flavor", ["stadia", "self"])
async def test_val34_room_h5_p10_then_one_new_place_asks_exactly_190_then_30_cells(flavor):
    fake = FakeValhalla()
    store = MemStore()
    fetcher = stadia(fake, today=Day()) if flavor == "stadia" else valhalla(fake)
    est = DbCachedEstimator(store, fetcher=fetcher)
    path = "/matrix/v1" if flavor == "stadia" else "/sources_to_targets"

    first = FetchStats()
    assert await est.warm(room_pairs(HOMES5, PLACES10), stats=first) == 190
    # 2·H·P + P·(P−1) = 190 ô, không phải hình chữ nhật bao 15 × 15 = 225; 5 nhà cùng tập đích → 1 khối, mỗi quán 1 khối
    assert (first.matrix_cells, first.matrix_requests, first.stadia_credits) == (190, 11, 1900)
    assert len(store.rows) == 190  # flavor nào cũng làm ấm đủ mọi cặp
    n_first = len(fake.bodies(path))

    second = FetchStats()
    assert await est.warm(room_pairs(HOMES5, [*PLACES10, NEW_PLACE]), stats=second) == 30
    assert (second.matrix_cells, second.matrix_requests, second.stadia_credits) == (30, 2, 300)  # không 256
    new_bodies = fake.bodies(path)[n_first:]
    assert sorted((len(b["sources"]), len(b["targets"])) for b in new_bodies) == [(1, 15), (15, 1)]
    asked = cells_asked(fake, path)
    assert len(asked) == 220 and len(set(asked)) == 220  # cả hai lượt: không cặp nào hỏi hai lần
    assert len(store.rows) == 220
    if flavor == "stadia":
        assert fetcher.credits_used_today == 2200
    else:
        assert fetcher.credits_used_today == 0
    assert await est.warm(room_pairs(HOMES5, [*PLACES10, NEW_PLACE]), stats=FetchStats()) == 0
    assert len(cells_asked(fake, path)) == 220  # đủ rồi: không ra mạng


async def test_val35_failed_cells_are_not_cached_and_only_they_are_asked_again():
    store = MemStore()
    homes, places = HOMES5[:2], PLACES10[:3]
    pairs = room_pairs(homes, places)  # 2·2·3 + 3·2 = 18 cặp; khối: {nhà} × quán, mỗi quán × (nhà + quán khác)
    bad = FakeValhalla(empty={(0, 0)})  # ô đầu của MỖI yêu cầu rỗng (`distance: null`)
    first = FetchStats()
    est = DbCachedEstimator(store, fetcher=valhalla(bad))
    saved = await est.warm(pairs, stats=first)
    assert first.matrix_cells == 18 and saved == 18 - first.matrix_requests
    missing = {k2(a, b) for a, b in pairs} - set(store.rows)
    assert len(missing) == first.matrix_requests  # ô rỗng không ghi cache
    same = FetchStats()
    assert await est.warm(pairs, stats=same) == 0  # cùng process: ô null đang nhớ trong RAM, không hỏi lại
    assert (same.matrix_cells, same.known_null) == (0, len(missing))

    good = FakeValhalla()  # process mới (RAM trống): hỏi lại đúng các ô còn thiếu
    again = FetchStats()
    assert await DbCachedEstimator(store, fetcher=valhalla(good)).warm(pairs, stats=again) == len(missing)
    assert set(cells_asked(good)) == missing and len(cells_asked(good)) == len(missing)
    assert again.matrix_cells == len(missing)

    # Cả yêu cầu lỗi (500) ⇒ không ghi gì, lần sau hỏi lại đủ
    store2 = MemStore()
    assert await DbCachedEstimator(store2, fetcher=valhalla(FakeValhalla(status=500))).warm(pairs) == 0
    assert store2.rows == {}


async def test_val36_warm_and_routes_count_stats_for_the_credit_log():
    fake = FakeValhalla()
    est = DbCachedEstimator(MemStore(), fetcher=stadia(fake, today=Day()))
    stats = FetchStats()
    await est.warm([(A, C), (B, C)], stats=stats)  # 1 khối 2 × 1
    await est.routes([(A, C), (C, A), (A, C)], stats=stats)  # 2 route (trùng gộp)
    await est.routes([(A, C)], stats=stats)  # có shape rồi: không route
    assert (stats.matrix_cells, stats.matrix_requests, stats.routes) == (2, 1, 2)
    assert stats.stadia_credits == 2 * 10 + 2 * 20 == est.fetcher.credits_used_today


async def test_val37_null_cells_are_remembered_in_ram_not_asked_again_until_ttl():
    clock = Clock()
    x = (10.7953, 106.7218)  # "Landmark 81": mọi ô vào/ra null (đo thật 2026-12-03)
    fake = FakeValhalla(null_points={coord_key(x)})
    store = MemStore()
    est = DbCachedEstimator(store, fetcher=stadia(fake, today=Day()), null_ttl_s=3600, clock=clock)
    homes, places = HOMES5[:2], [*PLACES10[:3], x]
    pairs = room_pairs(homes, places)  # 2·2·4 + 4·3 = 28 cặp, 2·(2+3) = 10 cặp chạm x
    first = FetchStats()
    assert await est.warm(pairs, stats=first) == 18
    assert first.matrix_cells == 28 and first.known_null == 0
    assert not any(coord_key(x) in key for key in store.rows)  # null không ghi DB

    again = FetchStats()
    n = len(fake.requests)
    assert await est.warm(pairs, stats=again) == 0
    assert len(fake.requests) == n and (again.matrix_cells, again.known_null) == (0, 10)  # không tốn credit
    m = await est.amatrix([homes[0]], [x])
    assert m[0][0].source is TravelSource.ESTIMATE  # vẫn hiện ước lượng như trước

    # Thêm quán mới: chỉ hỏi 2·(H + P) = 2·(2 + 4) = 12 cặp của quán mới, KHÔNG hỏi lại 10 cặp null
    new = FetchStats()
    assert await est.warm(room_pairs(homes, [*places, NEW_PLACE]), stats=new) == 12 - 2  # quán mới ↔ x vẫn null
    assert (new.matrix_cells, new.known_null) == (12, 10)

    clock.t += 3601  # hết hạn nhớ ⇒ hỏi lại (Stadia có thể đã sửa dữ liệu)
    late = FetchStats()
    await est.warm(pairs, stats=late)
    assert (late.matrix_cells, late.known_null) == (10, 0)


async def test_val38_no_response_is_not_remembered_as_null():
    clock = Clock()
    store = MemStore()
    pairs = [(A, C), (B, C)]
    for fake, kw in (
        (FakeValhalla(status=500), {}),  # lỗi HTTP
        (FakeValhalla(), {"daily_credits": 0}),  # chạm trần credit: không ra mạng
        (FakeValhalla(exc=httpx.ConnectError("x")), {}),
    ):
        est = DbCachedEstimator(store, fetcher=stadia(fake, today=Day(), cooldown_s=0, **kw), clock=clock)
        assert await est.warm(pairs) == 0
        stats = FetchStats()
        await est.warm(pairs, stats=stats)
        assert stats.known_null == 0 and stats.matrix_cells == 2  # lần sau hỏi lại đủ
    # Phản hồi 200 nhưng không có `sources_to_targets` ⇒ cũng coi như không phản hồi
    bad = stadia(FakeValhalla(), today=Day())

    async def garbage(path, body):
        return {"units": "kilometers"}

    bad._post = garbage  # type: ignore[method-assign]
    assert await bad.amatrix_cells([A], [C]) is None
    assert await bad.amatrix_cells([A] * 30, [C] * 30) is None  # quá trần ô: không gọi


# ── R7: `/route` "không có đường" ─────────────────────────────────────────────────────────────────────
async def test_val39_no_route_400_is_not_an_outage_no_cooldown():
    """HTTP 400 + `error_code` (Valhalla 442) là lỗi của CẶP: trả NO_ROUTE, không nghỉ — cặp khác vẫn có đường."""
    clock = Clock()
    fake = FakeValhalla(no_route_points={coord_key(D)})
    est = stadia(fake, today=Day(), cooldown_s=60, clock=clock)
    assert await est.aroute_checked(A, D) is NO_ROUTE
    assert await est.aroute(A, D) is None  # hợp đồng cũ của `aroute` giữ nguyên
    r = await est.aroute(A, C)  # cùng thời điểm, không bị nghỉ 60 s
    assert r is not None and r.shape
    # 400 KHÔNG có error_code (thân lạ) vẫn là lỗi dịch vụ như trước: None + nghỉ
    plain = FakeValhalla(route_status=400)
    bad = stadia(plain, today=Day(), cooldown_s=60, clock=clock)
    assert await bad.aroute_checked(A, C) is None
    assert await bad.aroute_checked(B, C) is None
    assert len(plain.requests) == 1  # đang nghỉ: lần hai không ra mạng


async def test_val40_routes_remember_no_route_pairs_until_ttl_but_not_errors():
    clock = Clock()
    fake = FakeValhalla(no_route_points={coord_key(D)})
    store = MemStore()
    est = DbCachedEstimator(store, fetcher=stadia(fake, today=Day()), null_ttl_s=3600, clock=clock)
    pairs = [(A, D), (D, C), (A, C)]
    first = FetchStats()
    r_ad, r_dc, r_ac = await est.routes(pairs, stats=first)
    assert (r_ad.shape, r_dc.shape) == (None, None) and r_ac.shape is not None
    assert first.routes == 3 and first.known_null == 0
    assert not any(coord_key(D) in key for key in store.rows)  # không ghi DB

    # Lượt xem sau: không hỏi lại 2 cặp không có đường ⇒ không tốn 2 × 20 credit
    n = len(fake.requests)
    again = FetchStats()
    await est.routes(pairs, stats=again)
    assert len(fake.requests) == n and (again.routes, again.known_null) == (0, 2)

    clock.t += 3601  # hết hạn ⇒ hỏi lại
    late = FetchStats()
    await est.routes(pairs, stats=late)
    assert late.routes == 2

    # Lỗi dịch vụ (500) KHÔNG bị nhớ: lần sau vẫn hỏi
    broken = FakeValhalla(route_status=500)
    est2 = DbCachedEstimator(MemStore(), fetcher=stadia(broken, today=Day(), cooldown_s=0), clock=clock)
    await est2.routes([(A, C)])
    await est2.routes([(A, C)])
    assert len(broken.requests) == 2
