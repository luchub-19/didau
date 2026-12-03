"""Thời gian di chuyển thống nhất (ALGORITHMS §2, T-84).

Một nguồn duy nhất cho auto-plan, `TravelTimeConflictRule` và (T-86/T-87) ALGO-02/03/04:
xe máy, mỗi kết quả mang `source`. Ước lượng Haversine là mặc định miễn phí; Google Routes
`computeRouteMatrix` chỉ tồn tại khi `PLACES_PROVIDER=google` + có key (`get_travel_estimator`) và luôn lùi
về ước lượng khi lỗi/quá hạn/quá trần.

Hai lớp API: đồng bộ (`leg`/`matrix`/`minutes`) — KHÔNG bao giờ gọi mạng, chỉ trả cache Google nếu có hoặc
ước lượng; bất đồng bộ (`aleg`/`amatrix`) — nơi duy nhất Google được gọi. Chỗ cần số Google phải `await amatrix`
để làm ấm cache trước khi chạy phần đồng bộ.

Gđ7 (CR-15, `docs/phase7/ALGORITHMS.md` §5): `ROUTING_PROVIDER=valhalla` → `DbCachedEstimator`: cache DB
(`travel_legs`) → Valhalla tự host → ước lượng. Khác Google: `amatrix` của nó CHỈ đọc cache (không chờ mạng lúc
tính hoà); Valhalla chỉ được gọi ở `warm` (làm ấm sau commit) và `routes` (người xem đường của mình/lịch).
"""

import asyncio
import logging
import math
import time
from abc import ABC, abstractmethod
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone
from enum import Enum
from typing import TYPE_CHECKING, Any, ClassVar

from app.core import algo_config as cfg

if TYPE_CHECKING:
    import httpx

    from app.config import Settings

Coord = tuple[float, float]

logger = logging.getLogger(__name__)


def haversine_distance_km(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
) -> float:
    """Tính khoảng cách đường chim bay giữa hai tọa độ địa lý theo công thức Haversine (km)."""
    radius = 6371.0  # Bán kính Trái Đất xấp xỉ tính bằng km
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(delta_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return radius * c


class TravelSource(str, Enum):
    """Nguồn của một chặng; giao diện ghi "ước lượng" khi `ESTIMATE`."""

    ESTIMATE = "ESTIMATE"
    GOOGLE = "GOOGLE"
    VALHALLA = "VALHALLA"


@dataclass(frozen=True, slots=True)
class Leg:
    """Một chặng di chuyển. `minutes` KHÔNG gồm `BUFFER_MIN` (gửi xe/đi bộ)."""

    minutes: int
    distance_km: float
    source: TravelSource = TravelSource.ESTIMATE


def minutes_for_km(km: float, speed_kmh: float = cfg.MOTORBIKE_KMH) -> int:
    """`ceil(km ÷ MOTORBIKE_KMH × 60)` — phút cho mọi nguồn trừ Google (gđ7 §5)."""
    # round(…, 6): tránh ceil nhảy +1 vì sai số float khi quãng đường là bội đúng của vận tốc
    return math.ceil(round(km / max(1.0, speed_kmh) * 60.0, 6))


def coord_key(c: Coord) -> str:
    """Khoá cache `travel_legs`: toạ độ làm tròn `ROUTE_COORD_DECIMALS` số ("10.7725,106.6980"). Chỉ server dùng."""
    d = cfg.ROUTE_COORD_DECIMALS
    return f"{round(c[0], d):.{d}f},{round(c[1], d):.{d}f}"


@dataclass(frozen=True, slots=True)
class Route:
    """Một chặng kèm hình dạng đường (polyline mã hoá, độ chính xác 6). `shape` None = chưa có (ước lượng)."""

    leg: Leg
    shape: str | None = None


@dataclass(frozen=True, slots=True)
class CachedLeg:
    """Một dòng `travel_legs`. Phút KHÔNG lưu làm nguồn sự thật: tính lại từ km để đổi `MOTORBIKE_KMH` là có hiệu
    lực ngay (cột `minutes` trong DB chỉ để đọc tay)."""

    from_key: str
    to_key: str
    distance_km: float
    shape: str | None = None
    source: TravelSource = TravelSource.VALHALLA

    def to_leg(self) -> Leg:
        return Leg(minutes_for_km(self.distance_km), self.distance_km, self.source)


class ILegStore(ABC):
    """Kho bền của chặng (bảng `travel_legs`); hiện thực ở `app/repositories/travel_leg_repo.py`."""

    @abstractmethod
    async def get_many(self, keys: Sequence[tuple[str, str]]) -> dict[tuple[str, str], CachedLeg]:
        """Các dòng có trong kho cho các cặp (from_key, to_key); cặp thiếu không có mục."""

    @abstractmethod
    async def save_legs(self, legs: Sequence[CachedLeg]) -> None:
        """Ghi km (thêm hoặc cập nhật), GIỮ `shape` đã có."""

    @abstractmethod
    async def save_shapes(self, legs: Sequence[CachedLeg]) -> None:
        """Ghi `shape`; dòng chưa có thì thêm cùng km của `/route`, dòng đã có thì giữ km cũ (của ma trận)."""


class ITravelTimeEstimator(ABC):
    """Ước lượng thời gian di chuyển giữa các toạ độ (CR-02, mở rộng ở T-84)."""

    @abstractmethod
    def leg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        """Chặng từ a=(lat, lng) đến b=(lat, lng), không gọi mạng."""

    def minutes(self, a: Coord, b: Coord) -> int:
        """Số phút di chuyển từ a đến b (tương thích ngược, không gồm gửi xe)."""
        return self.leg(a, b).minutes

    def matrix(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None = None,
    ) -> list[list[Leg]]:
        """Ma trận `[i][j]` = chặng từ origins[i] đến dests[j] (đồng bộ, không gọi mạng)."""
        return [[self.leg(o, d, depart_at) for d in dests] for o in origins]

    async def aleg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        """Bản bất đồng bộ của `leg` (Google chỉ được gọi từ đây)."""
        return (await self.amatrix([a], [b], depart_at))[0][0]

    async def amatrix(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None = None,
    ) -> list[list[Leg]]:
        """Bản bất đồng bộ của `matrix`; mặc định giống bản đồng bộ."""
        return self.matrix(origins, dests, depart_at)

    async def acached_matrix(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None = None,
    ) -> list[list[Leg]]:
        """Chỉ đọc cache (RAM/DB) rồi ước lượng — KHÔNG BAO GIỜ gọi mạng. Mặc định = `matrix` đồng bộ; estimator
        có cache DB ghi đè để đọc được DB (ALGO-04 chạy sau mỗi phiếu dùng hàm này)."""
        return self.matrix(origins, dests, depart_at)


class HaversineTravelEstimator(ITravelTimeEstimator):
    """`minutes = ceil(haversine × DETOUR_FACTOR / MOTORBIKE_KMH × 60)` (§2).

    Không cộng gửi xe: `parking_minutes` mặc định 0 (trước T-84 là 10 và vận tốc 30 km/h). `depart_at` bị bỏ
    qua (ước lượng không biết giờ cao điểm — biên dự phòng do ALGO-03/04 tính).
    """

    def __init__(
        self,
        average_speed_kmh: float = cfg.MOTORBIKE_KMH,
        detour_factor: float = cfg.DETOUR_FACTOR,
        parking_minutes: int = 0,
    ) -> None:
        self.average_speed_kmh = max(1.0, average_speed_kmh)
        self.detour_factor = max(1.0, detour_factor)
        self.parking_minutes = max(0, parking_minutes)

    def leg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        distance_km = haversine_distance_km(a[0], a[1], b[0], b[1]) * self.detour_factor
        # round(…, 6): tránh ceil nhảy +1 vì sai số float khi quãng đường là bội đúng của vận tốc
        driving = math.ceil(round(distance_km / self.average_speed_kmh * 60.0, 6))
        return Leg(driving + self.parking_minutes, distance_km, TravelSource.ESTIMATE)


def _parse_duration_s(raw: Any) -> float | None:
    """`"160s"` (protobuf Duration dạng JSON) → 160.0; sai định dạng → None."""
    if not isinstance(raw, str) or not raw.endswith("s"):
        return None
    try:
        value = float(raw[:-1])
    except ValueError:
        return None
    return value if value >= 0 and math.isfinite(value) else None


def _departure_time(depart_at: datetime | None) -> str | None:
    """RFC 3339 UTC cho `departureTime`; None khi không có hoặc đã qua (Google từ chối giờ quá khứ)."""
    if depart_at is None:
        return None
    if depart_at.tzinfo is None:
        # Giờ trên phòng là giờ Việt Nam; datetime ngây thơ coi như UTC+7
        from app.core.time_utils import VIETNAM_TZ

        depart_at = depart_at.replace(tzinfo=VIETNAM_TZ)
    utc = depart_at.astimezone(UTC)
    if utc <= datetime.now(UTC):
        return None
    return utc.strftime("%Y-%m-%dT%H:%M:%SZ")


class GoogleRouteMatrixEstimator(ITravelTimeEstimator):
    """Google Routes API `computeRouteMatrix` (xe máy, có giao thông), lùi về ước lượng.

    Chỉ dựng qua `get_travel_estimator()` khi `PLACES_PROVIDER=google` + key; `httpx` chỉ được import lúc
    thật sự gọi. Không bao giờ ném lỗi ra ngoài: mọi sự cố → ước lượng cho phần tử/chặng đó. Backend không đọc
    hay lưu thứ gì của Google ngoài `duration`/`distanceMeters`/`condition`.
    """

    URL = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix"
    FIELD_MASK = "originIndex,destinationIndex,duration,distanceMeters,condition"

    def __init__(
        self,
        api_key: str,
        fallback: ITravelTimeEstimator | None = None,
        client: "httpx.AsyncClient | None" = None,
        timeout_s: float = cfg.GOOGLE_ROUTES_TIMEOUT_S,
        daily_limit: int = cfg.GOOGLE_DAILY_ELEMENT_LIMIT,
        today: Callable[[], date] | None = None,
    ) -> None:
        self.api_key = api_key
        self.fallback = fallback or HaversineTravelEstimator()
        self._client = client
        self.timeout_s = timeout_s
        self.daily_limit = daily_limit
        self._today = today or (lambda: datetime.now(UTC).date())
        self._quota_day: date | None = None
        self._quota_used = 0

    def leg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        # Đồng bộ không gọi mạng; `CachedEstimator` bọc ngoài sẽ trả số Google đã làm ấm nếu có.
        return self.fallback.leg(a, b, depart_at)

    async def amatrix(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None = None,
    ) -> list[list[Leg]]:
        result = self.fallback.matrix(origins, dests, depart_at)
        if not origins or not dests or len(dests) > cfg.GOOGLE_MAX_ELEMENTS:
            return result
        rows_per_call = max(1, cfg.GOOGLE_MAX_ELEMENTS // len(dests))
        for start in range(0, len(origins), rows_per_call):
            chunk = origins[start : start + rows_per_call]
            if not self._take_quota(len(chunk) * len(dests)):
                break  # hết trần ngày: phần còn lại giữ ước lượng
            for el in await self._fetch(chunk, dests, depart_at):
                i, j = el[0], el[1]
                result[start + i][j] = el[2]
        return result

    def _take_quota(self, elements: int) -> bool:
        today = self._today()
        if self._quota_day != today:
            self._quota_day, self._quota_used = today, 0
        if self._quota_used + elements > self.daily_limit:
            return False
        self._quota_used += elements
        return True

    async def _fetch(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None,
    ) -> list[tuple[int, int, Leg]]:
        """Các phần tử Google trả được (đã lọc lỗi); mọi lỗi toàn yêu cầu → danh sách rỗng."""

        def waypoint(c: Coord) -> dict[str, Any]:
            return {"waypoint": {"location": {"latLng": {"latitude": c[0], "longitude": c[1]}}}}

        body: dict[str, Any] = {
            "origins": [waypoint(c) for c in origins],
            "destinations": [waypoint(c) for c in dests],
            "travelMode": cfg.TRAVEL_MODE,
            "routingPreference": "TRAFFIC_AWARE",
        }
        departure = _departure_time(depart_at)
        if departure is not None:
            body["departureTime"] = departure
        headers = {
            "X-Goog-Api-Key": self.api_key,
            "X-Goog-FieldMask": self.FIELD_MASK,
            "Content-Type": "application/json",
        }
        try:
            payload = await asyncio.wait_for(self._post(body, headers), self.timeout_s)
        except Exception as exc:  # noqa: BLE001 — hợp đồng: không ném lỗi ra ngoài, lùi về ước lượng
            logger.warning("Routes API lỗi, lùi về ước lượng: %s", type(exc).__name__)
            return []
        if not isinstance(payload, list):
            return []
        out: list[tuple[int, int, Leg]] = []
        for el in payload:
            parsed = self._parse_element(el, len(origins), len(dests))
            if parsed is not None:
                out.append(parsed)
        return out

    async def _post(self, body: dict[str, Any], headers: dict[str, str]) -> Any:
        import httpx  # nạp lười: cờ tắt thì không bao giờ import

        if self._client is not None:
            resp = await self._client.post(self.URL, json=body, headers=headers)
        else:
            async with httpx.AsyncClient(timeout=self.timeout_s) as client:
                resp = await client.post(self.URL, json=body, headers=headers)
        resp.raise_for_status()
        return resp.json()

    @staticmethod
    def _parse_element(el: Any, n_origins: int, n_dests: int) -> tuple[int, int, Leg] | None:
        if not isinstance(el, dict):
            return None
        i, j = el.get("originIndex", 0), el.get("destinationIndex", 0)  # protobuf bỏ trường = 0
        if not (isinstance(i, int) and isinstance(j, int) and 0 <= i < n_origins and 0 <= j < n_dests):
            return None
        if el.get("condition") != "ROUTE_EXISTS":
            return None
        seconds = _parse_duration_s(el.get("duration"))
        meters = el.get("distanceMeters", 0)  # protobuf bỏ trường = 0
        if seconds is None or not isinstance(meters, int | float) or meters < 0:
            return None
        return i, j, Leg(math.ceil(round(seconds / 60.0, 6)), meters / 1000.0, TravelSource.GOOGLE)


class CachedEstimator(ITravelTimeEstimator):
    """Cache RAM 15' cho kết quả Google; kết quả ước lượng KHÔNG cache (rẻ, và để lần sau thử lại Google).

    Khoá = (toạ độ làm tròn 3 số, đích, khung `GOOGLE_CACHE_BUCKET_MIN` phút của giờ khởi hành).
    """

    def __init__(
        self,
        inner: ITravelTimeEstimator,
        ttl_s: float = cfg.GOOGLE_CACHE_TTL_S,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.inner = inner
        self.ttl_s = ttl_s
        self._clock = clock
        self._store: dict[tuple, tuple[float, Leg]] = {}

    @staticmethod
    def _key(a: Coord, b: Coord, depart_at: datetime | None) -> tuple:
        d = cfg.GOOGLE_COORD_DECIMALS
        bucket = (
            None
            if depart_at is None
            else int(depart_at.timestamp() // (cfg.GOOGLE_CACHE_BUCKET_MIN * 60))
        )
        return (round(a[0], d), round(a[1], d), round(b[0], d), round(b[1], d), bucket)

    def _peek(self, a: Coord, b: Coord, depart_at: datetime | None) -> Leg | None:
        key = self._key(a, b, depart_at)
        hit = self._store.get(key)
        if hit is None:
            return None
        if self._clock() - hit[0] >= self.ttl_s:
            del self._store[key]
            return None
        return hit[1]

    def leg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        return self._peek(a, b, depart_at) or self.inner.leg(a, b, depart_at)

    async def amatrix(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None = None,
    ) -> list[list[Leg]]:
        result: list[list[Leg | None]] = [
            [self._peek(o, d, depart_at) for d in dests] for o in origins
        ]
        rows = [i for i, row in enumerate(result) if any(x is None for x in row)]
        cols = sorted({j for i in rows for j, x in enumerate(result[i]) if x is None})
        if rows:
            # Chỉ hỏi hình chữ nhật nhỏ nhất chứa các ô còn thiếu
            fresh = await self.inner.amatrix(
                [origins[i] for i in rows], [dests[j] for j in cols], depart_at
            )
            now = self._clock()
            for ri, i in enumerate(rows):
                for ci, j in enumerate(cols):
                    got = fresh[ri][ci]
                    if result[i][j] is None:
                        result[i][j] = got
                    if got.source is TravelSource.GOOGLE:
                        self._store[self._key(origins[i], dests[j], depart_at)] = (now, got)
        return [[x for x in row if x is not None] for row in result]


_VN_TZ = timezone(timedelta(hours=7))


def _today_vn() -> date:
    return datetime.now(_VN_TZ).date()


class ValhallaEstimator(ITravelTimeEstimator):
    """Valhalla (`motor_scooter`, km), lùi về ước lượng — gđ7 §5, `docs/phase7/VALHALLA.md`; R2 thêm flavor Stadia.

    Hai flavor (`flavor`), cùng dạng phản hồi Valhalla, khác ở:
    - `self` (mặc định): Valhalla tự host — `POST /sources_to_targets` (km) + `POST /route` (shape), header `X-Route-Key`
      khi có khoá, trần `VALHALLA_MAX_PAIRS` ô/yêu cầu, không tính credit.
    - `stadia`: Stadia Maps — `POST /matrix/v1` + `POST /route/v1`, header `Authorization: Stadia-Auth <khoá>` (khoá
      KHÔNG bao giờ nằm trong URL), trần 625 ô/yêu cầu; tính credit (route 20, matrix 10/ô) vào bộ đếm theo ngày
      giờ VN: vượt `daily_credits` thì không ra mạng. HTTP 429 (hết credit tháng) → nghỉ `cooldown_429_s`.

    Không bao giờ ném lỗi ra ngoài: lỗi toàn yêu cầu / ô rỗng → ước lượng cho ô đó (nơi gọi KHÔNG ghi cache ô có
    `source = ESTIMATE`). Sau một lỗi mạng/HTTP thì nghỉ `VALHALLA_COOLDOWN_S` giây (PC tắt → không chờ timeout mãi).
    Bộ đếm credit nằm trong RAM của process (mất khi khởi động lại; trần chỉ là phanh an toàn, không thay dashboard).
    """

    _PATHS: ClassVar[dict[str, dict[str, str]]] = {
        "self": {"route": "/route", "matrix": "/sources_to_targets"},
        "stadia": {"route": "/route/v1", "matrix": "/matrix/v1"},
    }

    def __init__(
        self,
        url: str,
        key: str = "",
        fallback: ITravelTimeEstimator | None = None,
        client: "httpx.AsyncClient | None" = None,
        timeout_s: float = cfg.VALHALLA_TIMEOUT_S,
        cooldown_s: float = cfg.VALHALLA_COOLDOWN_S,
        clock: Callable[[], float] = time.monotonic,
        flavor: str = "self",
        daily_credits: int = cfg.STADIA_DAILY_CREDITS,
        cooldown_429_s: float = cfg.VALHALLA_COOLDOWN_429_S,
        today: Callable[[], date] | None = None,
    ) -> None:
        flavor = (flavor or "self").strip().lower()
        if flavor not in self._PATHS:
            logger.warning("VALHALLA_FLAVOR=%r không hợp lệ, dùng 'self'", flavor)
            flavor = "self"
        self.flavor = flavor
        self.daily_credits = daily_credits
        self.cooldown_429_s = cooldown_429_s
        self._today = today or _today_vn
        self._credit_day: date | None = None
        self._credits_used = 0
        self.url = url.rstrip("/")
        self.key = key
        self.fallback = fallback or HaversineTravelEstimator()
        self._client = client
        self.timeout_s = timeout_s
        self.cooldown_s = cooldown_s
        self._clock = clock
        self._down_until = 0.0

    @property
    def max_pairs(self) -> int:
        """Trần ô (nguồn × đích) mỗi yêu cầu ma trận theo flavor."""
        return cfg.STADIA_MAX_PAIRS if self.flavor == "stadia" else cfg.VALHALLA_MAX_PAIRS

    @property
    def credits_used_today(self) -> int:
        """Credit Stadia đã tiêu hôm nay (giờ VN) trong process; luôn 0 ở flavor `self`."""
        if self._credit_day != self._today():
            return 0
        return self._credits_used

    def _reserve_credits(self, cost: int) -> bool:
        """Trừ trước `cost` credit; False (không trừ) nếu vượt trần ngày. Flavor `self` không tính."""
        if self.flavor != "stadia":
            return True
        today = self._today()
        if self._credit_day != today:
            self._credit_day, self._credits_used = today, 0
        if self._credits_used + cost > self.daily_credits:
            logger.warning(
                "Stadia: chạm trần credit/ngày (%d/%d, cần thêm %d), lùi về ước lượng",
                self._credits_used,
                self.daily_credits,
                cost,
            )
            return False
        self._credits_used += cost
        return True

    def leg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        # Đồng bộ không gọi mạng; `DbCachedEstimator` bọc ngoài trả số Valhalla đã lưu nếu có.
        return self.fallback.leg(a, b, depart_at)

    async def amatrix(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None = None,
    ) -> list[list[Leg]]:
        result = self.fallback.matrix(origins, dests, depart_at)
        max_pairs = self.max_pairs
        if not origins or not dests or len(dests) > max_pairs:
            return result
        rows_per_call = max(1, max_pairs // len(dests))
        for start in range(0, len(origins), rows_per_call):
            chunk = origins[start : start + rows_per_call]
            for i, j, leg in await self._fetch_matrix(chunk, dests) or []:
                result[start + i][j] = leg
        return result

    async def amatrix_cells(
        self, origins: Sequence[Coord], dests: Sequence[Coord]
    ) -> list[tuple[int, int, Leg]] | None:
        """MỘT yêu cầu ma trận (≤ `max_pairs` ô): các ô có km `(i, j, leg)`. None = không có phản hồi dùng được
        (đang nghỉ / chạm trần credit / lỗi / quá trần ô) — khác phản hồi hợp lệ có ô `null` (ô đó vắng trong danh
        sách). `DbCachedEstimator.warm` dựa vào khác biệt này để chỉ nhớ ô null thật (R3)."""
        if not origins or not dests or len(origins) * len(dests) > self.max_pairs:
            return None
        return await self._fetch_matrix(origins, dests)

    async def aroute(self, a: Coord, b: Coord) -> Route | None:
        """Chặng a → b kèm `shape` (polyline 6); None khi lỗi / không có đường (nơi gọi lùi về ước lượng)."""
        r = await self.aroute_checked(a, b)
        return r if isinstance(r, Route) else None

    async def aroute_checked(self, a: Coord, b: Coord) -> "Route | NoRoute | None":
        """Như `aroute` nhưng tách `NO_ROUTE` (máy chủ trả lời: cặp này không có đường — nơi gọi được phép nhớ)
        khỏi None (lỗi / đang nghỉ / hết credit / phản hồi hỏng — lần sau hỏi lại). R7."""
        body = {
            "locations": [_loc(a), _loc(b)],
            "costing": cfg.VALHALLA_COSTING,
            "units": "kilometers",
            "directions_type": "none",  # không cần chỉ dẫn từng ngã rẽ, chỉ cần hình dạng + tổng km
        }
        payload = await self._call(
            self._PATHS[self.flavor]["route"], body, cost=cfg.STADIA_ROUTE_CREDITS
        )
        if payload is NO_ROUTE:
            return NO_ROUTE
        return self._parse_route(payload)

    def _available(self) -> bool:
        return self._clock() >= self._down_until

    async def _call(self, path: str, body: dict[str, Any], cost: int = 0) -> Any:
        """JSON trả về, hoặc None khi đang nghỉ / hết trần credit / lỗi (lỗi thì bắt đầu nghỉ), hoặc `NO_ROUTE`
        khi máy chủ trả HTTP 400 kèm `error_code` của Valhalla (vd 442 "No path could be found", 171 không bám được
        đường): lỗi của CẶP ĐIỂM, không phải của dịch vụ ⇒ KHÔNG nghỉ (trước R7 một cặp không có đường làm mọi
        đường khác lùi ước lượng 60 s).

        `cost` = credit Stadia của yêu cầu này, trừ TRƯỚC khi gọi (lỗi/timeout vẫn tính — thận trọng)."""
        if not self._available() or not self._reserve_credits(cost):
            return None
        try:
            return await asyncio.wait_for(self._post(path, body), self.timeout_s)
        except Exception as exc:  # noqa: BLE001 — hợp đồng: không ném lỗi ra ngoài, lùi về ước lượng
            response = getattr(exc, "response", None)
            status = getattr(response, "status_code", None)
            if status == 400 and _valhalla_error_code(response) is not None:
                logger.info("Valhalla %s: cặp điểm không có đường (error_code %s)", path, _valhalla_error_code(response))
                return NO_ROUTE
            rate_limited = self.flavor == "stadia" and status == 429
            self._down_until = self._clock() + (self.cooldown_429_s if rate_limited else self.cooldown_s)
            logger.warning(
                "Valhalla %s lỗi%s, lùi về ước lượng: %s",
                path,
                " (429: hết credit/quá tốc độ, nghỉ dài)" if rate_limited else "",
                type(exc).__name__,
            )
            return None

    async def _post(self, path: str, body: dict[str, Any]) -> Any:
        import httpx  # nạp lười: cờ tắt thì không bao giờ import

        headers = {"Content-Type": "application/json"}
        if self.key:
            if self.flavor == "stadia":
                headers["Authorization"] = f"Stadia-Auth {self.key}"  # header, không bao giờ ?api_key= (khỏi lọt log URL)
            else:
                headers["X-Route-Key"] = self.key
        url = self.url + path
        if self._client is not None:
            resp = await self._client.post(url, json=body, headers=headers)
        else:
            async with httpx.AsyncClient(timeout=self.timeout_s) as client:
                resp = await client.post(url, json=body, headers=headers)
        resp.raise_for_status()
        return resp.json()

    async def _fetch_matrix(
        self, origins: Sequence[Coord], dests: Sequence[Coord]
    ) -> list[tuple[int, int, Leg]] | None:
        """Các ô có km; None khi không có phản hồi hoặc phản hồi không có `sources_to_targets` dạng mảng/đối tượng."""
        body = {
            "sources": [_loc(c) for c in origins],
            "targets": [_loc(c) for c in dests],
            "costing": cfg.VALHALLA_COSTING,
            "units": "kilometers",
        }
        payload = await self._call(
            self._PATHS[self.flavor]["matrix"],
            body,
            cost=len(origins) * len(dests) * cfg.STADIA_MATRIX_CELL_CREDITS,
        )
        if not isinstance(payload, dict) or not isinstance(payload.get("sources_to_targets"), list | dict):
            return None
        return self._parse_matrix(payload["sources_to_targets"], len(origins), len(dests))

    @staticmethod
    def _parse_matrix(data: Any, n_origins: int, n_dests: int) -> list[tuple[int, int, Leg]]:
        """Hai định dạng: mặc định (mảng hàng, mỗi ô `{from_index, to_index, distance, time}`) và gọn
        (`verbose: false` → `{distances: [[…]]}`). Ô thiếu/không có đường (`distance: null`) bị bỏ."""
        out: list[tuple[int, int, Leg]] = []

        def add(i: Any, j: Any, km: Any) -> None:
            if not (isinstance(i, int) and isinstance(j, int)):
                return
            if not (0 <= i < n_origins and 0 <= j < n_dests):
                return
            if isinstance(km, bool) or not isinstance(km, int | float):
                return
            if not math.isfinite(km) or km < 0:
                return
            out.append((i, j, Leg(minutes_for_km(float(km)), float(km), TravelSource.VALHALLA)))

        if isinstance(data, dict):
            rows = data.get("distances")
            if isinstance(rows, list):
                for i, row in enumerate(rows):
                    if isinstance(row, list):
                        for j, km in enumerate(row):
                            add(i, j, km)
            return out
        if not isinstance(data, list):
            return out
        for i, row in enumerate(data):
            if not isinstance(row, list):
                continue
            for j, cell in enumerate(row):
                if isinstance(cell, dict):
                    add(cell.get("from_index", i), cell.get("to_index", j), cell.get("distance"))
        return out

    @staticmethod
    def _parse_route(payload: Any) -> Route | None:
        if not isinstance(payload, dict):
            return None
        trip = payload.get("trip")
        if not isinstance(trip, dict):
            return None
        legs = trip.get("legs")
        summary = trip.get("summary")
        if not (isinstance(legs, list) and legs and isinstance(summary, dict)):
            return None
        shape = legs[0].get("shape") if isinstance(legs[0], dict) else None
        km = summary.get("length")
        if not isinstance(shape, str) or not shape:
            return None
        if isinstance(km, bool) or not isinstance(km, int | float) or not math.isfinite(km) or km < 0:
            return None
        return Route(Leg(minutes_for_km(float(km)), float(km), TravelSource.VALHALLA), shape)


class NoRoute(Enum):
    """Máy chủ định tuyến trả lời rõ: cặp điểm này không có đường (khác lỗi / không phản hồi). R7."""

    NO_ROUTE = "NO_ROUTE"


NO_ROUTE = NoRoute.NO_ROUTE


def _valhalla_error_code(response: Any) -> int | None:
    """`error_code` (số) trong thân lỗi JSON kiểu Valhalla, None nếu không đọc được."""
    try:
        code = response.json().get("error_code")
    except Exception:  # noqa: BLE001 — thân không phải JSON / không phải đối tượng
        return None
    return code if isinstance(code, int) and not isinstance(code, bool) else None


def _loc(c: Coord) -> dict[str, float]:
    return {"lat": c[0], "lon": c[1]}


def plan_matrix_blocks(
    pairs: Sequence[tuple[Coord, Coord]], max_pairs: int
) -> list[tuple[list[Coord], list[Coord]]]:
    """Chia các cặp (nguồn → đích) thành các hình chữ nhật nguồn × đích phủ ĐÚNG các cặp đó (R3, D2).

    Gom cặp theo nguồn → các nguồn có CÙNG tập đích thành một hình chữ nhật → cắt cột rồi hàng sao cho mỗi khối
    ≤ `max_pairs` ô. Mỗi khối = một yêu cầu ma trận. Không ô thừa (Stadia tính credit theo ô), không cặp nào lặp;
    cặp trùng khoá (`coord_key`) gộp một, cặp cùng điểm bỏ. Thứ tự theo lần xuất hiện đầu (tất định).
    Ví dụ thêm 1 quán X vào phòng đã ấm (5 nhà + 10 quán): mọi nguồn cũ có tập đích {X} → một khối 15 × 1, X có
    tập đích 15 điểm → một khối 1 × 15 ⇒ 30 ô thay vì hình chữ nhật bao 16 × 16 = 256 ô.
    """
    by_src: dict[str, tuple[Coord, dict[str, Coord]]] = {}
    for a, b in pairs:
        ka, kb = coord_key(a), coord_key(b)
        if ka != kb:
            by_src.setdefault(ka, (a, {}))[1].setdefault(kb, b)
    groups: dict[frozenset[str], tuple[list[Coord], list[Coord]]] = {}
    for a, dsts in by_src.values():
        groups.setdefault(frozenset(dsts), ([], list(dsts.values())))[0].append(a)
    cap = max(1, max_pairs)
    blocks: list[tuple[list[Coord], list[Coord]]] = []
    for srcs, dsts in groups.values():
        for c in range(0, len(dsts), cap):
            cols = dsts[c : c + cap]
            rows_per_block = max(1, cap // len(cols))
            for r in range(0, len(srcs), rows_per_block):
                blocks.append((srcs[r : r + rows_per_block], cols))
    return blocks


@dataclass(slots=True)
class FetchStats:
    """Số việc đã GIAO cho Valhalla/Stadia trong một lượt (log credit R3). Gồm cả yêu cầu bị bỏ vì đang nghỉ /
    chạm trần credit, nên `stadia_credits` là trần trên ước tính, không phải số Stadia thật sự trừ."""

    matrix_cells: int = 0
    matrix_requests: int = 0
    routes: int = 0
    known_null: int = 0
    """Cặp thiếu nhưng KHÔNG hỏi vì vừa trả `null` / `/route` NO_ROUTE (đang nhớ trong RAM, `ROUTE_NULL_CELL_TTL_S`)."""

    @property
    def stadia_credits(self) -> int:
        return self.matrix_cells * cfg.STADIA_MATRIX_CELL_CREDITS + self.routes * cfg.STADIA_ROUTE_CREDITS


class DbCachedEstimator(ITravelTimeEstimator):
    """Cache DB (`travel_legs`, không TTL) → Valhalla → ước lượng (gđ7 §5).

    - Đồng bộ `leg`/`matrix`: bản sao RAM của những dòng đã đọc/ghi trong process, rồi ước lượng.
    - `amatrix`/`acached_matrix`: đọc RAM → DB, ô thiếu → ước lượng. KHÔNG gọi mạng (lúc tính hoà không chờ mạng).
    - `warm`: hỏi Valhalla ĐÚNG các cặp còn thiếu (`plan_matrix_blocks`: nhiều hình chữ nhật, không ô thừa — R3),
      ghi ô thành công; ô được trả lời `null` nhớ trong RAM `null_ttl_s` giây để không hỏi lại mỗi lượt.
    - `routes`: chặng + `shape`; thiếu `shape` thì gọi `/route` (song song, có trần) và ghi lại.
    `fetcher` None (URL trống) = chỉ đọc cache. Lỗi DB không làm hỏng thao tác chính: coi như cache trống.
    """

    def __init__(
        self,
        store: ILegStore,
        fetcher: ValhallaEstimator | None = None,
        fallback: ITravelTimeEstimator | None = None,
        memory_limit: int = cfg.ROUTE_MEMORY_LIMIT,
        null_ttl_s: float = cfg.ROUTE_NULL_CELL_TTL_S,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.store = store
        self.fetcher = fetcher
        self.fallback = fallback or HaversineTravelEstimator()
        self.memory_limit = memory_limit
        self.null_ttl_s = null_ttl_s
        self._clock = clock
        self._mem: dict[tuple[str, str], CachedLeg] = {}
        self._null_until: dict[tuple[str, str], float] = {}  # cặp đã trả `null` → hết nhớ lúc (đồng hồ `clock`)
        # Cặp `/route` trả NO_ROUTE (R7) — tách khỏi ô ma trận null: đo R1 thấy ô ma trận null mà `/route` cùng cặp
        # vẫn có đường (Bùi Viện → Landmark 81), nên ô null KHÔNG được chặn `/route`.
        self._no_route_until: dict[tuple[str, str], float] = {}

    def _known_null(
        self, k: tuple[str, str], now: float, memo: dict[tuple[str, str], float] | None = None
    ) -> bool:
        memo = self._null_until if memo is None else memo
        until = memo.get(k)
        if until is None:
            return False
        if now >= until:
            del memo[k]
            return False
        return True

    def _remember_null(
        self,
        keys: Sequence[tuple[str, str]],
        now: float,
        memo: dict[tuple[str, str], float] | None = None,
    ) -> None:
        memo = self._null_until if memo is None else memo
        if len(memo) + len(keys) > self.memory_limit:
            memo.clear()
        for k in keys[: self.memory_limit]:
            memo[k] = now + self.null_ttl_s

    @property
    def can_fetch(self) -> bool:
        return self.fetcher is not None

    def _remember(self, legs: Sequence[CachedLeg]) -> None:
        if len(self._mem) + len(legs) > self.memory_limit:
            self._mem.clear()
        for cl in legs[: self.memory_limit]:
            self._mem[(cl.from_key, cl.to_key)] = cl

    def leg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        hit = self._mem.get((coord_key(a), coord_key(b)))
        return hit.to_leg() if hit is not None else self.fallback.leg(a, b, depart_at)

    async def load(self, pairs: Sequence[tuple[Coord, Coord]]) -> dict[tuple[str, str], CachedLeg]:
        """Các dòng cache có cho các cặp (RAM trước, thiếu thì một truy vấn DB). Không gọi mạng."""
        keys = list(dict.fromkeys((coord_key(a), coord_key(b)) for a, b in pairs))
        found = {k: self._mem[k] for k in keys if k in self._mem}
        missing = [k for k in keys if k not in found]
        if missing:
            try:
                got = await self.store.get_many(missing)
            except Exception:  # DB lỗi → coi như chưa có cache, lùi về ước lượng
                logger.exception("Không đọc được cache travel_legs")
                got = {}
            self._remember(list(got.values()))
            found.update(got)
        return found

    async def amatrix(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None = None,
    ) -> list[list[Leg]]:
        found = await self.load([(o, d) for o in origins for d in dests])
        return [
            [
                found[(coord_key(o), coord_key(d))].to_leg()
                if (coord_key(o), coord_key(d)) in found
                else self.fallback.leg(o, d, depart_at)
                for d in dests
            ]
            for o in origins
        ]

    async def acached_matrix(
        self,
        origins: Sequence[Coord],
        dests: Sequence[Coord],
        depart_at: datetime | None = None,
    ) -> list[list[Leg]]:
        return await self.amatrix(origins, dests, depart_at)

    async def warm(
        self, pairs: Sequence[tuple[Coord, Coord]], stats: FetchStats | None = None
    ) -> int:
        """Lấy km Valhalla cho ĐÚNG các cặp chưa có trong cache; trả số dòng đã ghi.

        Cặp thiếu được chia bằng `plan_matrix_blocks` (mỗi khối một yêu cầu ≤ trần ô của flavor, chạy song song
        `ROUTE_WARM_MATRIX_CONCURRENCY`) — không hỏi ô thừa, không hỏi cặp nào hai lần (R3, D2). Cặp trùng điểm
        (cùng khoá) bỏ qua — ước lượng đã là 0. Ô không ghi DB khi: yêu cầu không có phản hồi (lỗi/nghỉ/hết credit —
        lần sau hỏi lại) hoặc phản hồi trả `null` (nhớ trong RAM `null_ttl_s` giây, trong lúc đó không hỏi lại).
        `stats` (nếu có) được cộng số ô/yêu cầu đã giao cho fetcher và số cặp bỏ qua vì đang nhớ null.
        """
        if self.fetcher is None:
            return 0
        wanted = {
            (coord_key(a), coord_key(b)): (a, b) for a, b in pairs if coord_key(a) != coord_key(b)
        }
        if not wanted:
            return 0
        found = await self.load(list(wanted.values()))
        now = self._clock()
        missing = [k for k in wanted if k not in found]
        todo = [wanted[k] for k in missing if not self._known_null(k, now)]
        if stats is not None:
            stats.known_null += len(missing) - len(todo)
        if not todo:
            return 0
        fetcher = self.fetcher
        blocks = plan_matrix_blocks(todo, fetcher.max_pairs)
        if stats is not None:
            stats.matrix_requests += len(blocks)
            stats.matrix_cells += sum(len(s) * len(d) for s, d in blocks)
        sem = asyncio.Semaphore(cfg.ROUTE_WARM_MATRIX_CONCURRENCY)

        async def one(srcs: list[Coord], dsts: list[Coord]) -> list[tuple[int, int, Leg]] | None:
            async with sem:
                return await fetcher.amatrix_cells(srcs, dsts)

        results = await asyncio.gather(*(one(s, d) for s, d in blocks))
        fresh: list[CachedLeg] = []
        nulls: list[tuple[str, str]] = []
        for (srcs, dsts), cells in zip(blocks, results, strict=True):
            if cells is None:  # không có phản hồi: không ghi, không nhớ null — lần sau hỏi lại
                continue
            got = {(i, j): leg for i, j, leg in cells}
            # Khối phủ đúng các cặp cần: mọi ô của khối đều là một cặp thiếu
            for i, a in enumerate(srcs):
                for j, b in enumerate(dsts):
                    leg = got.get((i, j))
                    if leg is not None and leg.source is TravelSource.VALHALLA:
                        fresh.append(CachedLeg(coord_key(a), coord_key(b), leg.distance_km))
                    else:
                        nulls.append((coord_key(a), coord_key(b)))
        if nulls:
            self._remember_null(nulls, self._clock())
        if fresh:
            try:
                await self.store.save_legs(fresh)
            except Exception:
                logger.exception("Không ghi được cache travel_legs")
                return 0
            self._remember(fresh)
        return len(fresh)

    async def routes(
        self,
        pairs: Sequence[tuple[Coord, Coord]],
        *,
        fetch: bool = True,
        limit: int | None = None,
        stats: FetchStats | None = None,
    ) -> list[Route]:
        """Chặng + hình dạng cho từng cặp (cùng thứ tự). Thiếu `shape` và `fetch` → gọi `/route` cho tối đa `limit`
        cặp (song song `ROUTE_SHAPE_CONCURRENCY`), ghi lại; còn lại trả km cache/ước lượng với `shape` None.
        Cặp `/route` trả lời "không có đường" (NO_ROUTE) nhớ trong RAM `null_ttl_s` giây, trong lúc đó không hỏi lại
        (R7: mỗi lượt xem vòng không tốn lại 20 credit Stadia/cặp). Lỗi / không phản hồi thì KHÔNG nhớ.
        `stats` (nếu có) được cộng số `/route` đã giao cho fetcher và số cặp bỏ qua vì đang nhớ NO_ROUTE."""
        found = await self.load(pairs)
        need: dict[tuple[str, str], tuple[Coord, Coord]] = {}
        if fetch and self.fetcher is not None:
            now = self._clock()
            for a, b in pairs:
                k = (coord_key(a), coord_key(b))
                if k[0] != k[1] and (k not in found or found[k].shape is None):
                    if k in need:
                        continue
                    if self._known_null(k, now, self._no_route_until):
                        if stats is not None:
                            stats.known_null += 1
                        continue
                    need[k] = (a, b)
            if limit is not None:
                need = dict(list(need.items())[: max(0, limit)])
        if need:
            fetcher = self.fetcher
            assert fetcher is not None
            if stats is not None:
                stats.routes += len(need)
            sem = asyncio.Semaphore(cfg.ROUTE_SHAPE_CONCURRENCY)

            async def one(a: Coord, b: Coord) -> Route | NoRoute | None:
                async with sem:
                    return await fetcher.aroute_checked(a, b)

            got = await asyncio.gather(*(one(a, b) for a, b in need.values()))
            fresh: list[CachedLeg] = []
            no_route = [k for k, r in zip(need, got, strict=True) if r is NO_ROUTE]
            if no_route:
                self._remember_null(no_route, self._clock(), self._no_route_until)
            for k, r in zip(need, got, strict=True):
                if not isinstance(r, Route):
                    continue
                old = found.get(k)
                km = old.distance_km if old is not None else r.leg.distance_km
                fresh.append(CachedLeg(k[0], k[1], km, r.shape))
            if fresh:
                try:
                    await self.store.save_shapes(fresh)
                except Exception:
                    logger.exception("Không ghi được hình dạng đường vào travel_legs")
                self._remember(fresh)
                found.update({(cl.from_key, cl.to_key): cl for cl in fresh})
        out: list[Route] = []
        for a, b in pairs:
            hit = found.get((coord_key(a), coord_key(b)))
            out.append(
                Route(hit.to_leg(), hit.shape) if hit is not None else Route(self.fallback.leg(a, b))
            )
        return out


_instance: ITravelTimeEstimator | None = None
_instance_key: tuple | None = None


def get_travel_estimator(settings: "Settings | None" = None) -> ITravelTimeEstimator:
    """Estimator dùng chung của backend (singleton theo cấu hình).

    `ROUTING_PROVIDER=valhalla` → `DbCachedEstimator` (cache DB; + `ValhallaEstimator` khi có `VALHALLA_URL`);
    ngược lại `PLACES_PROVIDER=google` + `GOOGLE_MAPS_SERVER_KEY` → `CachedEstimator(GoogleRouteMatrixEstimator)`;
    ngược lại → `HaversineTravelEstimator` thuần, không bao giờ import/gọi mạng hay đọc DB.
    """
    global _instance, _instance_key
    from app.config import get_settings

    s = settings or get_settings()
    routing = s.ROUTING_PROVIDER.strip().lower()
    key = (
        s.PLACES_PROVIDER,
        s.GOOGLE_MAPS_SERVER_KEY,
        routing,
        s.VALHALLA_URL,
        s.VALHALLA_KEY,
        s.VALHALLA_TIMEOUT_S,
        s.VALHALLA_FLAVOR,
        s.VALHALLA_DAILY_CREDITS,
        s.VALHALLA_COOLDOWN_429_S,
    )
    if _instance is not None and _instance_key == key:
        return _instance
    base = HaversineTravelEstimator()
    if routing == "valhalla":
        # Nạp lười: tầng domain chỉ biết ILegStore; kho thật mở session riêng (đọc dữ liệu đã commit)
        from app.repositories.travel_leg_repo import SessionLegStore

        fetcher = (
            ValhallaEstimator(
                s.VALHALLA_URL,
                s.VALHALLA_KEY,
                fallback=base,
                timeout_s=s.VALHALLA_TIMEOUT_S,
                flavor=s.VALHALLA_FLAVOR,
                daily_credits=s.VALHALLA_DAILY_CREDITS,
                cooldown_429_s=s.VALHALLA_COOLDOWN_429_S,
            )
            if s.VALHALLA_URL.strip()
            else None
        )
        _instance = DbCachedEstimator(SessionLegStore(), fetcher=fetcher, fallback=base)
    elif s.PLACES_PROVIDER == "google" and s.GOOGLE_MAPS_SERVER_KEY:
        _instance = CachedEstimator(
            GoogleRouteMatrixEstimator(
                s.GOOGLE_MAPS_SERVER_KEY, fallback=base, daily_limit=s.GOOGLE_ROUTES_DAILY_LIMIT
            )
        )
    else:
        _instance = base
    _instance_key = key
    return _instance


def reset_travel_estimator() -> None:
    """Xoá singleton (test, hoặc khi đổi cấu hình lúc chạy)."""
    global _instance, _instance_key
    _instance, _instance_key = None, None
