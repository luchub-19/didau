"""T-86: GET /group-center, WS GROUP_CENTER_UPDATED; T1.4: POST /omp/recommend đa chặng + Layered DP.

Postgres thật, TestClient đồng bộ (cùng khung với test T-85). Thời gian đi dùng estimator giả có số cố định
(không mạng); riêng vài ca dùng estimator Haversine thật để chắc đường đi qua `get_travel_estimator()`.
"""

import asyncio
import json
import math
from collections.abc import AsyncGenerator, Generator, Sequence
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.api.v1.websocket as ws_module
import app.main as main_module
import app.services.algorithm_service as algo_module
from app.api.deps import get_db, set_event_bus
from app.api.v1.router import api_router, register_exception_handlers
from app.config import get_settings
from app.core import algo_config as cfg
from app.domain.models import Room
from app.domain.patterns.event_bus import InMemoryEventBus
from app.domain.patterns.itinerary.travel import (
    Coord,
    HaversineTravelEstimator,
    ITravelTimeEstimator,
    Leg,
)
from app.main import app
from app.services.websocket_manager import (
    WebSocketConnectionManager,
    reset_websocket_manager,
    set_websocket_manager,
)

engine = create_async_engine(get_settings().DATABASE_URL, poolclass=NullPool)
Session = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

if not any(getattr(r, "prefix", "") == "/api/v1" for r in app.routes):
    app.include_router(api_router)
register_exception_handlers(app)

H = "X-Member-Token"
FX = json.loads(
    (Path(__file__).resolve().parents[1] / "fixtures" / "algo-fixtures.json").read_text(
        encoding="utf-8"
    )
)
PTS = FX["points"]
# Toạ độ riêng khác thường: không được xuất hiện nguyên văn trong bất kỳ phản hồi nào
SECRET = {"bao": (10.7626123, 106.6820456), "nam": (10.7950789, 106.7218321), "linh": (10.8015654, 106.6185987)}


class FixedEstimator(ITravelTimeEstimator):
    """Km cố định theo (xuất phát, đích) — có thể KHÔNG đối xứng; thiếu cặp thì dùng Haversine. Đếm số lần hỏi
    ma trận (`amatrix`) để chắc estimator chỉ chạy khi có hoà."""

    def __init__(self, table: dict[tuple[Coord, Coord], float]) -> None:
        self.table = table
        self.calls = 0
        self._fallback = HaversineTravelEstimator()

    def leg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        if (a, b) in self.table:
            km = self.table[(a, b)]
            return Leg(math.ceil(km / 25 * 60), km)
        return self._fallback.leg(a, b)

    async def amatrix(
        self, origins: Sequence[Coord], dests: Sequence[Coord], depart_at: datetime | None = None
    ) -> list[list[Leg]]:
        self.calls += 1
        return self.matrix(origins, dests, depart_at)


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    created_rooms: list[str] = []

    async def _db() -> AsyncGenerator[AsyncSession, None]:
        async with Session() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    old_factory = ws_module.get_session_factory()
    old_main_factory = main_module.AsyncSessionLocal
    ws_module.set_session_factory(Session)
    main_module.AsyncSessionLocal = Session
    app.dependency_overrides[get_db] = _db
    set_event_bus(InMemoryEventBus())
    set_websocket_manager(WebSocketConnectionManager())
    with TestClient(app) as c:
        c.created_rooms = created_rooms  # type: ignore[attr-defined]
        yield c

    async def _cleanup() -> None:
        async with Session() as session:
            for room_id in created_rooms:
                await session.execute(delete(Room).where(Room.id == room_id))
            await session.commit()

    asyncio.run(_cleanup())
    app.dependency_overrides.pop(get_db, None)
    ws_module.set_session_factory(old_factory)
    main_module.AsyncSessionLocal = old_main_factory
    reset_websocket_manager()


@pytest.fixture
def estimator(monkeypatch: pytest.MonkeyPatch) -> FixedEstimator:
    est = FixedEstimator({})
    monkeypatch.setattr(algo_module, "get_travel_estimator", lambda: est)
    return est


def _room(client: TestClient, **extra: Any) -> dict[str, Any]:
    res = client.post(
        "/api/v1/rooms",
        json={
            "title": "Phòng T-86",
            "event_date": "2026-11-20",
            "creator_nickname": "Host",
            "max_places_per_member": None,
            **extra,
        },
    )
    assert res.status_code == 201, res.text
    data = res.json()
    client.created_rooms.append(data["room"]["id"])  # type: ignore[attr-defined]
    return {
        "id": data["room"]["id"],
        "code": data["room"]["code"],
        "room": data["room"],
        "host_id": data["creator_member"]["id"],
        "host": {H: data["member_token"]},
    }


def _join(client: TestClient, room: dict[str, Any], nickname: str) -> dict[str, Any]:
    res = client.post("/api/v1/rooms/join", json={"room_code": room["code"], "nickname": nickname})
    assert res.status_code == 200, res.text
    data = res.json()
    return {"id": data["member"]["id"], "h": {H: data["member_token"]}, "token": data["member_token"]}


def _share(client: TestClient, room: dict[str, Any], who: dict[str, Any], lat: float, lng: float) -> None:
    res = client.patch(
        f"/api/v1/rooms/{room['id']}/members/me",
        headers=who["h"],
        json={"origin_lat": lat, "origin_lng": lng},
    )
    assert res.status_code == 200, res.text


def _place(
    client: TestClient,
    room: dict[str, Any],
    who: dict[str, Any],
    name: str,
    lat: float | None,
    lng: float | None,
    category: str = "FOOD",
) -> str:
    # loại ghi rõ: hoà phiếu gđ7 tính theo từng loại, không để bộ nhận diện tự đoán theo tên
    body: dict[str, Any] = {"name": name, "category": category}
    if lat is not None:
        body.update(latitude=lat, longitude=lng)
    res = client.post(f"/api/v1/rooms/{room['id']}/places", headers=who["h"], json=body)
    assert res.status_code == 201, res.text
    return res.json()["id"]


def _vote(client: TestClient, room: dict[str, Any], who: dict[str, Any], place_id: str, value: int = 1) -> None:
    res = client.post(
        f"/api/v1/rooms/{room['id']}/places/{place_id}/votes", headers=who["h"], json={"vote_value": value}
    )
    assert res.status_code == 200, res.text


def _trio(client: TestClient) -> tuple[dict[str, Any], dict[str, Any]]:
    """Phòng với Bảo (host), Nam, Linh đều đã chia sẻ vị trí (toạ độ riêng khác thường)."""
    room = _room(client)
    host = {"id": room["host_id"], "h": room["host"]}
    nam, linh = _join(client, room, "Nam"), _join(client, room, "Linh")
    for who, key in ((host, "bao"), (nam, "nam"), (linh, "linh")):
        _share(client, room, who, *SECRET[key])
    room["people"] = {"bao": host, "nam": nam, "linh": linh}
    return room, room["people"]


def _no_secret(obj: Any) -> None:
    text = json.dumps(obj, ensure_ascii=False)
    for lat, lng in SECRET.values():
        assert str(lat) not in text and str(lng) not in text


def _drain_until_pong(ws: Any) -> list[dict[str, Any]]:
    ws.send_json({"type": "PING", "payload": {}})
    out: list[dict[str, Any]] = []
    for _ in range(80):
        msg = ws.receive_json()
        out.append(msg)
        if msg["type"] == "PONG":
            return out
    raise AssertionError("Không nhận được PONG")


# ── ALGO-01 ───────────────────────────────────────────────────────────────────────────────────────
def test_tc01_group_center_three_members(client: TestClient) -> None:
    room, people = _trio(client)
    res = client.get(f"/api/v1/rooms/{room['id']}/group-center", headers=people["nam"]["h"])
    assert res.status_code == 200, res.text
    body = res.json()
    exp = FX["group_center"]["expect"]
    assert body["available"] is True and body["member_count"] == 3
    assert body["center"]["lat"] == pytest.approx(exp["lat"], abs=0.0015)
    assert body["center"]["lng"] == pytest.approx(exp["lng"], abs=0.0015)
    # làm tròn 3 chữ số
    assert body["center"]["lat"] == round(body["center"]["lat"], 3)
    assert body["center"]["lng"] == round(body["center"]["lng"], 3)
    assert body["area_label"]
    pois = body["nearby_pois"]
    assert 0 < len(pois) <= 10
    dists = [p["distance_km"] for p in pois]
    assert dists == sorted(dists) and max(dists) <= 2.0
    _no_secret(body)


def test_group_center_unavailable_below_two(client: TestClient) -> None:
    room = _room(client)
    host = {"id": room["host_id"], "h": room["host"]}
    url = f"/api/v1/rooms/{room['id']}/group-center"
    assert client.get(url, headers=host["h"]).json() == {
        "available": False,
        "center": None,
        "area_label": None,
        "member_count": 0,
        "nearby_pois": [],
    }
    _share(client, room, host, *SECRET["bao"])
    one = client.get(url, headers=host["h"]).json()
    assert one["available"] is False and one["member_count"] == 1 and one["center"] is None


def test_meeting_point_is_not_part_of_group_center(client: TestClient) -> None:
    room = _room(client)
    host = {"id": room["host_id"], "h": room["host"]}
    assert client.patch(
        f"/api/v1/rooms/{room['id']}",
        headers=host["h"],
        json={"origin_lat": 10.9, "origin_lng": 106.9},
    ).status_code == 200
    nam = _join(client, room, "Nam")
    _share(client, room, nam, *SECRET["nam"])
    body = client.get(f"/api/v1/rooms/{room['id']}/group-center", headers=host["h"]).json()
    assert body["available"] is False and body["member_count"] == 1


def test_tc02_adding_member_changes_center_and_ws_event(client: TestClient) -> None:
    room = _room(client)
    host = {"id": room["host_id"], "h": room["host"]}
    nam, linh = _join(client, room, "Nam"), _join(client, room, "Linh")
    url = f"/api/v1/rooms/{room['id']}/group-center"
    with client.websocket_connect(f"/ws/rooms/{room['id']}?token={linh['token']}") as ws:
        ws.send_json({"type": "SUBSCRIBE_ROOM", "payload": {}})
        _drain_until_pong(ws)

        _share(client, room, host, *SECRET["bao"])  # 1 người: chưa có gì để vẽ
        assert not [m for m in _drain_until_pong(ws) if m["type"] == "GROUP_CENTER_UPDATED"]

        _share(client, room, nam, *SECRET["nam"])  # đủ 2 → có tâm
        two = client.get(url, headers=host["h"]).json()
        msgs = _drain_until_pong(ws)
        ev = [m for m in msgs if m["type"] == "GROUP_CENTER_UPDATED"]
        assert len(ev) == 1
        assert ev[0]["payload"]["available"] is True and ev[0]["payload"]["member_count"] == 2
        assert ev[0]["payload"]["center"] == two["center"]
        member_updated = next(m for m in msgs if m["type"] == "MEMBER_UPDATED")
        assert ev[0]["state_version"] == member_updated["state_version"] + 1
        _no_secret(msgs)

        _share(client, room, linh, *SECRET["linh"])  # thêm người → tâm đổi
        three = client.get(url, headers=host["h"]).json()
        assert three["member_count"] == 3 and three["center"] != two["center"]
        ev = [m for m in _drain_until_pong(ws) if m["type"] == "GROUP_CENTER_UPDATED"]
        assert ev[-1]["payload"]["center"] == three["center"]

        for who in (linh, nam):  # còn 1 người → tâm mất
            client.patch(
                f"/api/v1/rooms/{room['id']}/members/me",
                headers=who["h"],
                json={"origin_lat": None, "origin_lng": None},
            )
        ev = [m for m in _drain_until_pong(ws) if m["type"] == "GROUP_CENTER_UPDATED"]
        assert ev[-1]["payload"] == {"available": False, "member_count": 1}


def test_algorithm_endpoints_require_membership(client: TestClient) -> None:
    room, _ = _trio(client)
    other = _room(client)
    gc_url = f"/api/v1/rooms/{room['id']}/group-center"
    assert client.get(gc_url).status_code == 401
    assert client.get(gc_url, headers=other["host"]).status_code == 401

    omp_url = f"/api/v1/rooms/{room['id']}/omp/recommend"
    assert client.post(omp_url, json={"stages": []}).status_code == 401
    assert client.post(omp_url, headers=other["host"], json={"stages": []}).status_code == 401


# ── T1.4: POST /omp/recommend (Multi-stage OMP + Layered DP + Option 1) ──────────────────────────
DOC = FX["tie_break"]["doc_case"]
DOC_COORDS = {p["id"]: (p["lat"], p["lng"]) for p in DOC["places"]}
OMP_URL = "/api/v1/rooms/{}/omp/recommend"


def _omp_post(
    client: TestClient,
    room: dict[str, Any],
    headers: dict[str, str],
    stages: list[dict[str, Any]],
    fairness_mode: str = "balanced",
) -> dict[str, Any]:
    res = client.post(
        OMP_URL.format(room["id"]),
        headers=headers,
        json={"stages": stages, "fairness_mode": fairness_mode},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    _no_secret(body)  # CR-11: không bao giờ rò toạ độ thành viên
    return body


def test_omp_recommend_single_stage_matches_tc04_and_fairness_modes(
    client: TestClient, estimator: FixedEstimator
) -> None:
    """1 chặng có 3 quán: mode `balanced` đề xuất Vạn Hạnh Mall theo OMP, không lộ toạ độ."""
    room, people = _trio(client)
    _join(client, room, "V4")
    _join(client, room, "V5")
    bao = people["bao"]
    ids = {spec["id"]: _place(client, room, bao, spec["id"], *DOC_COORDS[spec["id"]]) for spec in DOC["places"]}

    body = _omp_post(
        client,
        room,
        people["linh"]["h"],
        [{"activity_id": "dinner", "place_ids": list(ids.values())}],
        fairness_mode="balanced",
    )
    assert body["available"] is True and body["reason"] is None
    assert body["origin_count"] == 3 and body["excluded_member_count"] == 2
    assert body["fairness_mode"] == "balanced"
    assert body["params"] == {"lambda": cfg.OMP_LAMBDA, "k": cfg.OMP_K}
    assert body["stage_activity_ids"] == ["dinner"]
    assert body["recommended_place_ids"] == [ids["van_hanh_mall"]]
    assert [m["rank"] for m in body["member_round_trips"]] == [3, 2, 1]
    assert [m["weight"] for m in body["member_round_trips"]] == [1 + cfg.OMP_LAMBDA, 1 + cfg.OMP_LAMBDA / 2, 1.0]
    assert body["estimated"] is True and body["source"] == "ESTIMATE"
    assert estimator.calls >= 2


def test_omp_recommend_multistage_with_locked_anchor_and_saved_minutes(
    client: TestClient, estimator: FixedEstimator
) -> None:
    """Đa chặng: chặng cuối đã khoá làm mốc, DP tối ưu chặng 1+2 và tính saved_minutes_vs_minsum."""
    room, people = _trio(client)
    bao = people["bao"]
    # Quán cho chặng 1 (dinner), chặng 2 (cafe), chặng 3 (locked anchor)
    d_near = _place(client, room, bao, "Dinner Near", 10.770, 106.670)
    d_far = _place(client, room, bao, "Dinner Far", 10.850, 106.750)
    c_near = _place(client, room, bao, "Cafe Near", 10.772, 106.672, "DRINK")
    c_far = _place(client, room, bao, "Cafe Far", 10.860, 106.760, "DRINK")
    anchor = _place(client, room, bao, "Cinema Anchor", 10.782, 106.688, "ENTERTAINMENT")

    stages = [
        {"activity_id": "dinner", "place_ids": [d_near, d_far]},
        {"activity_id": "cafe", "place_ids": [c_near, c_far]},
        {"activity_id": "cinema", "place_ids": [anchor], "locked_place_id": anchor},
    ]

    minsum = _omp_post(client, room, bao["h"], stages, fairness_mode="minsum")
    minmax = _omp_post(client, room, bao["h"], stages, fairness_mode="minmax")
    assert minsum["available"] is True and minmax["available"] is True
    assert minmax["stage_activity_ids"] == ["dinner", "cafe", "cinema"]
    assert minmax["recommended_place_ids"][2] == anchor  # giữ nguyên mốc đã khoá
    assert minmax["pruned_combinations"] > 0
    assert minmax["max_minutes"] <= minsum["max_minutes"]
    assert minmax["saved_minutes_vs_minsum"] == max(0, minsum["max_minutes"] - minmax["max_minutes"])


def test_omp_recommend_option1_no_origins_and_single_origin(
    client: TestClient, estimator: FixedEstimator
) -> None:
    """Phương án 1: 0 người chia sẻ -> NO_ORIGINS (dù có điểm hẹn phòng); 1 người -> vẫn tối ưu lộ trình."""
    room = _room(client)
    host = {"id": room["host_id"], "h": room["host"]}
    meet = (10.7769, 106.7009)
    assert client.patch(
        f"/api/v1/rooms/{room['id']}", headers=host["h"], json={"origin_lat": meet[0], "origin_lng": meet[1]}
    ).status_code == 200
    nam = _join(client, room, "Nam")
    a = _place(client, room, host, "NearNam", 10.795, 106.721)
    b = _place(client, room, host, "FarNam", 10.700, 106.600)
    stages = [{"activity_id": "dinner", "place_ids": [a, b]}]

    # 0 thành viên chia sẻ vị trí -> NO_ORIGINS, không gọi estimator
    zero = _omp_post(client, room, host["h"], stages)
    assert zero["available"] is False and zero["reason"] == "NO_ORIGINS"
    assert zero["origin_count"] == 0 and zero["excluded_member_count"] == 2
    assert estimator.calls == 0

    # 1 thành viên chia sẻ vị trí -> available=True, origin_count=1, excluded=1
    _share(client, room, nam, *SECRET["nam"])
    one = _omp_post(client, room, nam["h"], stages)
    assert one["available"] is True and one["origin_count"] == 1 and one["excluded_member_count"] == 1
    assert one["recommended_place_ids"] == [a]
    assert [m["nickname"] for m in one["member_round_trips"]] == ["Nam"]
    assert one["member_round_trips"][0]["weight"] == 1.0
    assert str(meet[0]) not in json.dumps(one)


def test_omp_recommend_edge_cases_no_competing_and_no_coords(
    client: TestClient, estimator: FixedEstimator
) -> None:
    room, people = _trio(client)
    host = people["bao"]
    nocoord_a = _place(client, room, host, "X", None, None)
    nocoord_b = _place(client, room, host, "Y", None, None)

    empty = _omp_post(client, room, host["h"], [])
    assert empty["available"] is False and empty["reason"] == "NO_COMPETING_STAGE"

    no_coords = _omp_post(client, room, host["h"], [{"activity_id": "dinner", "place_ids": [nocoord_a, nocoord_b]}])
    assert no_coords["available"] is False and no_coords["reason"] == "NO_PLACE_COORDS"
    assert estimator.calls == 0


def test_omp_recommend_real_haversine_estimator_path(client: TestClient) -> None:
    """Không thay estimator: đường đi qua `get_travel_estimator()` thật (Haversine, không mạng)."""
    from app.domain.patterns.itinerary.travel import reset_travel_estimator

    reset_travel_estimator()
    room, people = _trio(client)
    host = people["bao"]
    near = _place(client, room, host, "Near", PTS["ben_thanh"]["lat"], PTS["ben_thanh"]["lng"])
    far = _place(client, room, host, "Far", 10.95, 106.95)
    body = _omp_post(client, room, host["h"], [{"activity_id": "dinner", "place_ids": [near, far]}])
    assert body["available"] is True and body["recommended_place_ids"] == [near]
    assert body["source"] == "ESTIMATE" and body["estimated"] is True

