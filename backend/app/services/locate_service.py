"""Lấy toạ độ cho quán người dùng tự thêm (T4.2): đọc link bản đồ + tìm địa chỉ qua Nominatim.

- Link dài (Google Maps, OpenStreetMap, Apple Maps) đọc toạ độ ngay trong URL, KHÔNG gọi mạng.
- Link rút gọn Google (`maps.app.goo.gl`, `goo.gl/maps`) giấu toạ độ ⇒ theo redirect, nhưng CHỈ khi mọi chặng đều
  là host Google (chống SSRF: backend không bao giờ mở URL tuỳ ý người dùng dán). Không gọi Places API, không key.
- Tìm địa chỉ: Nominatim (OSM, miễn phí), khoá trong khung thành phố của phòng (CR-18), ≤ 1 request/giây.
"""

import logging
import math
import re
from dataclasses import dataclass
from urllib.parse import parse_qs, unquote_plus, urlsplit

import httpx

from app.core.exceptions import AppException
from app.services.nominatim_service import NominatimService
from app.services.poi_service import city_bbox

logger = logging.getLogger(__name__)

# Host link rút gọn được phép theo redirect (goo.gl chỉ nhánh /maps).
SHORT_HOSTS = frozenset({"maps.app.goo.gl", "goo.gl"})
MAX_REDIRECTS = 5
REDIRECT_TIMEOUT_S = 5.0
SEARCH_LIMIT = 8
NOMINATIM_FETCH_LIMIT = 15


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lng / 2) ** 2
    )
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))

_NUM = r"(-?\d{1,3}(?:\.\d+)?)"
# `!3d<lat>!4d<lng>` = ghim của chính quán trong link Google (chính xác hơn `@lat,lng` là tâm khung nhìn).
_PIN_RE = re.compile(rf"!3d{_NUM}!4d{_NUM}")
_AT_RE = re.compile(rf"@{_NUM},{_NUM}")
_PAIR_RE = re.compile(rf"^\s*{_NUM}\s*,\s*\+?{_NUM}\s*$")
# Tham số mang "lat,lng" ở Google/Apple Maps
_PAIR_PARAMS = ("q", "query", "ll", "sll", "center", "destination", "daddr", "coordinates")


@dataclass(frozen=True)
class ParsedLink:
    latitude: float | None
    longitude: float | None
    name: str | None


def _valid(lat: float, lng: float) -> bool:
    return -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0 and not (lat == 0.0 and lng == 0.0)


def _pair(text: str) -> tuple[float, float] | None:
    m = _PAIR_RE.match(text)
    if not m:
        return None
    lat, lng = float(m.group(1)), float(m.group(2))
    return (lat, lng) if _valid(lat, lng) else None


def _is_google_host(host: str) -> bool:
    """google.com, www.google.com, maps.google.com, google.com.vn, consent.google.com … (KHÔNG google.evil.com)."""
    return any(host == root or host.endswith("." + root) for root in ("google.com", "google.com.vn"))


def is_short_link(url: str) -> bool:
    parts = urlsplit(url.strip())
    host = (parts.hostname or "").lower()
    if host == "maps.app.goo.gl":
        return True
    return host == "goo.gl" and parts.path.startswith("/maps")


def parse_map_link(url: str) -> ParsedLink:
    """Đọc toạ độ + tên quán từ một link bản đồ, không gọi mạng. Không đọc được thì trả `None`."""
    raw = url.strip()
    parts = urlsplit(raw)
    path = unquote_plus(parts.path)
    query = parse_qs(parts.query)

    name: str | None = None
    place = re.search(r"/maps/place/([^/@]+)", path)
    if place and not _pair(place.group(1)):
        name = place.group(1).strip() or None

    coords: tuple[float, float] | None = None
    if m := _PIN_RE.search(unquote_plus(raw)):
        lat, lng = float(m.group(1)), float(m.group(2))
        coords = (lat, lng) if _valid(lat, lng) else None

    if coords is None:
        for key in _PAIR_PARAMS:
            for value in query.get(key, []):
                if (pair := _pair(value)) is not None:
                    coords = pair
                    break
                if key in {"q", "query"} and name is None and value.strip():
                    name = value.strip()
            if coords is not None:
                break

    if coords is None:
        # /maps/search/10.77,106.70 hoặc /maps/place/10.77,106.70
        for seg in path.split("/"):
            if (pair := _pair(seg)) is not None:
                coords = pair
                break

    if coords is None and "mlat" in query and "mlon" in query:
        # OpenStreetMap: ?mlat=..&mlon=..
        pair = _pair(f"{query['mlat'][0]},{query['mlon'][0]}")
        coords = pair

    if coords is None and parts.fragment.startswith("map="):
        # OpenStreetMap: #map=<zoom>/<lat>/<lng>
        bits = parts.fragment[4:].split("/")
        if len(bits) == 3:
            coords = _pair(f"{bits[1]},{bits[2]}")

    if coords is None and (m := _AT_RE.search(path)):
        lat, lng = float(m.group(1)), float(m.group(2))
        coords = (lat, lng) if _valid(lat, lng) else None

    if coords is None:
        return ParsedLink(None, None, name)
    return ParsedLink(coords[0], coords[1], name)


def _consent_target(url: str) -> str | None:
    """consent.google.com?continue=<link thật> (máy chủ ở EU) → link thật."""
    parts = urlsplit(url)
    if (parts.hostname or "").lower() != "consent.google.com":
        return None
    target = parse_qs(parts.query).get("continue", [None])[0]
    return target


async def expand_short_link(url: str, client: httpx.AsyncClient) -> str:
    """Theo redirect của link rút gọn Google; chỉ đi tiếp khi chặng kế là host Google/short host."""
    current = url.strip()
    for _ in range(MAX_REDIRECTS):
        try:
            resp = await client.get(current, follow_redirects=False)
        except httpx.HTTPError as exc:
            logger.warning("Không mở được link rút gọn %s: %s", current, exc)
            raise AppException(
                code="LINK_UNREACHABLE",
                message="Không mở được link bản đồ, thử lại hoặc dán link đầy đủ.",
                status_code=502,
            ) from exc
        location = resp.headers.get("location")
        if not resp.is_redirect or not location:
            return current
        nxt = str(httpx.URL(current).join(location))
        if (target := _consent_target(nxt)) is not None:
            return target
        host = (urlsplit(nxt).hostname or "").lower()
        if host not in SHORT_HOSTS and not _is_google_host(host):
            # Redirect ra ngoài Google: không mở, chỉ đọc chính URL đích
            return nxt
        current = nxt
        if _is_google_host(host) and parse_map_link(current).latitude is not None:
            return current
    return current


async def resolve_map_link(url: str, client: httpx.AsyncClient | None = None) -> ParsedLink:
    """Link dài → đọc ngay; link rút gọn Google → mở rộng (≤ 5 chặng, chỉ host Google) rồi đọc."""
    parts = urlsplit(url.strip())
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise AppException(
            code="LINK_INVALID",
            message="Link không hợp lệ, hãy dán link bắt đầu bằng http:// hoặc https://.",
            status_code=422,
        )
    if not is_short_link(url):
        return parse_map_link(url)

    if client is not None:
        return parse_map_link(await expand_short_link(url, client))
    async with httpx.AsyncClient(
        timeout=REDIRECT_TIMEOUT_S,
        headers={"User-Agent": "Mozilla/5.0 (compatible; Tripper/1.0)"},
    ) as own:
        return parse_map_link(await expand_short_link(url, own))


async def search_address(
    service: NominatimService,
    query: str,
    city: str | None,
    *,
    lat: float | None = None,
    lng: float | None = None,
) -> list[dict[str, object]]:
    """Địa chỉ → tối đa 5 ứng viên trên toàn Việt Nam, ưu tiên quanh toạ độ/thành phố đang xem."""
    if lat is not None and lng is not None:
        box: tuple[float, float, float, float] | None = (
            max(-90.0, lat - 0.35),
            max(-180.0, lng - 0.35),
            min(90.0, lat + 0.35),
            min(180.0, lng + 0.35),
        )
    else:
        box = city_bbox(city)
    try:
        rows = await service.search(
            query,
            limit=NOMINATIM_FETCH_LIMIT,
            viewbox=box,
            bounded=False,
            country_codes="vn",
        )
    except Exception as exc:  # mọi lỗi mạng/HTTP của Nominatim gom về 503
        raise AppException(
            code="GEOCODER_UNAVAILABLE",
            message="Dịch vụ tìm địa chỉ đang bận, thử lại sau hoặc ghim trên bản đồ.",
            status_code=503,
        ) from exc
    out: list[dict[str, object]] = []
    for row in rows:
        cand_lat, cand_lng = float(row["latitude"]), float(row["longitude"])
        if not _valid(cand_lat, cand_lng):
            continue
        if any(
            _haversine_km(cand_lat, cand_lng, float(existing["latitude"]), float(existing["longitude"])) < 0.05
            for existing in out
        ):
            continue
        out.append(
            {
                "name": row.get("name") or None,
                "address": row.get("address") or None,
                "latitude": cand_lat,
                "longitude": cand_lng,
            }
        )
    if lat is not None and lng is not None:
        out.sort(key=lambda item: _haversine_km(lat, lng, float(item["latitude"]), float(item["longitude"])))
    return out[:SEARCH_LIMIT]
