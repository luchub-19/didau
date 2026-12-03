"""T4.2: đọc toạ độ từ link bản đồ + tìm địa chỉ (không gọi mạng thật: httpx.MockTransport / service giả)."""

from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI

from app.api.deps import get_current_member
from app.api.v1.router import api_router, register_exception_handlers
from app.core.exceptions import AppException
from app.services.locate_service import (
    expand_short_link,
    is_short_link,
    parse_map_link,
    resolve_map_link,
    search_address,
)
from app.services.nominatim_service import NominatimService, get_nominatim_service

# ---------- parse_map_link (không mạng) ----------


def test_google_place_link_prefers_pin_over_viewport() -> None:
    url = (
        "https://www.google.com/maps/place/C%C6%A1m+T%E1%BA%A5m+Ba+Ghi%E1%BB%81n/"
        "@10.7940000,106.6800000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d10.7951234!4d106.6812345"
    )
    p = parse_map_link(url)
    assert (p.latitude, p.longitude) == (10.7951234, 106.6812345)
    assert p.name == "Cơm Tấm Ba Ghiền"


def test_google_viewport_only() -> None:
    p = parse_map_link("https://www.google.com/maps/@21.0285,105.8542,15z")
    assert (p.latitude, p.longitude) == (21.0285, 105.8542)
    assert p.name is None


@pytest.mark.parametrize(
    "url",
    [
        "https://maps.google.com/?q=10.7769,106.7009",
        "https://www.google.com/maps/search/?api=1&query=10.7769%2C106.7009",
        "https://www.google.com/maps/search/10.7769,+106.7009",
        "https://maps.apple.com/?ll=10.7769,106.7009&q=Pin",
        "https://www.openstreetmap.org/?mlat=10.7769&mlon=106.7009#map=18/10.7769/106.7009",
        "https://www.openstreetmap.org/#map=18/10.7769/106.7009",
    ],
)
def test_coordinate_links(url: str) -> None:
    p = parse_map_link(url)
    assert (p.latitude, p.longitude) == (10.7769, 106.7009)


def test_query_text_without_coords_gives_name_only() -> None:
    p = parse_map_link("https://maps.google.com/?q=B%C3%A1nh+m%C3%AC+Hu%E1%BB%B3nh+Hoa&ftid=0x1:0x2")
    assert p.latitude is None and p.longitude is None
    assert p.name == "Bánh mì Huỳnh Hoa"


def test_out_of_range_coords_ignored() -> None:
    p = parse_map_link("https://www.google.com/maps/@200.0,106.7,15z")
    assert p.latitude is None


def test_short_link_detection() -> None:
    assert is_short_link("https://maps.app.goo.gl/AbC123")
    assert is_short_link("https://goo.gl/maps/xyz")
    assert not is_short_link("https://goo.gl/other")
    assert not is_short_link("https://www.google.com/maps/@1,2,3z")


# ---------- link rút gọn (MockTransport) ----------


def _client(handler: Any) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


@pytest.mark.asyncio
async def test_short_link_follows_google_redirect() -> None:
    seen: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(str(req.url))
        return httpx.Response(
            302,
            headers={"location": "https://www.google.com/maps/place/Qu%C3%A1n+A/data=!3d10.8!4d106.7"},
        )

    async with _client(handler) as client:
        p = await resolve_map_link("https://maps.app.goo.gl/AbC123", client)
    assert (p.latitude, p.longitude, p.name) == (10.8, 106.7, "Quán A")
    # Đích đã có toạ độ ⇒ không mở trang Google
    assert seen == ["https://maps.app.goo.gl/AbC123"]


@pytest.mark.asyncio
async def test_short_link_never_fetches_non_google_host() -> None:
    seen: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(str(req.url))
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest/meta-data"})

    async with _client(handler) as client:
        final = await expand_short_link("https://maps.app.goo.gl/evil", client)
    assert final == "http://169.254.169.254/latest/meta-data"
    assert seen == ["https://maps.app.goo.gl/evil"]


@pytest.mark.asyncio
async def test_lookalike_google_host_not_followed() -> None:
    seen: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(str(req.url))
        return httpx.Response(302, headers={"location": "https://google.com.evil.io/maps/x"})

    async with _client(handler) as client:
        await expand_short_link("https://maps.app.goo.gl/x", client)
    assert seen == ["https://maps.app.goo.gl/x"]


@pytest.mark.asyncio
async def test_consent_page_unwrapped() -> None:
    target = "https://www.google.com/maps/place/B/@10.7,106.6,17z"

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(
            302,
            headers={"location": "https://consent.google.com/m?continue=" + httpx.QueryParams({"x": target})["x"]},
        )

    async with _client(handler) as client:
        p = await resolve_map_link("https://maps.app.goo.gl/c", client)
    assert (p.latitude, p.longitude) == (10.7, 106.6)


@pytest.mark.asyncio
async def test_short_link_network_error_is_502() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timeout", request=req)

    async with _client(handler) as client:
        with pytest.raises(AppException) as exc:
            await resolve_map_link("https://maps.app.goo.gl/t", client)
    assert exc.value.code == "LINK_UNREACHABLE"
    assert exc.value.status_code == 502


@pytest.mark.asyncio
async def test_non_http_link_rejected() -> None:
    with pytest.raises(AppException) as exc:
        await resolve_map_link("javascript:alert(1)//maps")
    assert exc.value.code == "LINK_INVALID"


# ---------- tìm địa chỉ ----------


class FakeNominatim(NominatimService):
    def __init__(self, rows: list[dict[str, Any]] | None = None, fail: bool = False) -> None:
        self.rows = rows or []
        self.fail = fail
        self.calls: list[dict[str, Any]] = []

    async def search(self, query: str, *args: Any, **kwargs: Any) -> list[dict[str, Any]]:
        self.calls.append({"query": query, **kwargs})
        if self.fail:
            raise httpx.ConnectError("down")
        return self.rows


@pytest.mark.asyncio
async def test_search_address_bounded_to_city() -> None:
    fake = FakeNominatim(
        [
            {"name": "Chợ Bến Thành", "address": "Chợ Bến Thành, Quận 1", "latitude": 10.772, "longitude": 106.698},
            {"name": "Rác", "address": "", "latitude": 0.0, "longitude": 0.0},
        ]
    )
    out = await search_address(fake, "cho ben thanh", "HCM")
    assert out == [
        {"name": "Chợ Bến Thành", "address": "Chợ Bến Thành, Quận 1", "latitude": 10.772, "longitude": 106.698}
    ]
    call = fake.calls[0]
    assert call["viewbox"] == (10.35, 106.35, 11.17, 107.05)
    assert call["bounded"] is False
    assert call["country_codes"] == "vn"
    assert call["limit"] == 15

    # Sắp xếp gần -> xa theo toạ độ người dùng chia sẻ
    fake_near = FakeNominatim(
        [
            {"name": "Xa", "address": "Xa", "latitude": 16.50, "longitude": 108.50},
            {"name": "Gần", "address": "Gần", "latitude": 16.061, "longitude": 108.221},
        ]
    )
    sorted_out = await search_address(fake_near, "cau rong", None, lat=16.06, lng=108.22)
    assert sorted_out[0]["name"] == "Gần"
    assert sorted_out[1]["name"] == "Xa"
    assert fake_near.calls[0]["bounded"] is False
    assert fake_near.calls[0]["country_codes"] == "vn"
    assert fake_near.calls[0]["viewbox"] == pytest.approx((15.71, 107.87, 16.41, 108.57))


@pytest.mark.asyncio
async def test_search_address_without_city_not_bounded() -> None:
    fake = FakeNominatim()
    await search_address(fake, "abc street", None)
    assert fake.calls[0]["viewbox"] is None
    assert fake.calls[0]["bounded"] is False


@pytest.mark.asyncio
async def test_search_address_failure_is_503() -> None:
    with pytest.raises(AppException) as exc:
        await search_address(FakeNominatim(fail=True), "abc", "HCM")
    assert exc.value.code == "GEOCODER_UNAVAILABLE"
    assert exc.value.status_code == 503


@pytest.mark.asyncio
async def test_nominatim_viewbox_params() -> None:
    """viewbox của Nominatim là lng1,lat1,lng2,lat2 (trái-trên, phải-dưới) + bounded + countrycodes."""
    captured: dict[str, Any] = {}

    async def fake_get(self: httpx.AsyncClient, url: str, **kwargs: Any) -> httpx.Response:
        captured.update(kwargs)
        return httpx.Response(200, content=b"[]", request=httpx.Request("GET", url))

    service = NominatimService(user_agent="Test/1.0")
    original = httpx.AsyncClient.get
    httpx.AsyncClient.get = fake_get  # type: ignore[method-assign]
    try:
        await service.search("x", limit=5, viewbox=(10.0, 106.0, 11.0, 107.0), bounded=True, country_codes="vn")
    finally:
        httpx.AsyncClient.get = original  # type: ignore[method-assign]
    params = captured["params"]
    assert params["viewbox"] == "106.0,11.0,107.0,10.0"
    assert params["bounded"] == 1
    assert params["countrycodes"] == "vn"


# ---------- API (không DB: override thành viên + Nominatim) ----------


class _Member:
    def __init__(self, room_id: Any) -> None:
        self.id = uuid4()
        self.room_id = room_id


def _app(room_id: Any, fake: NominatimService) -> FastAPI:
    app = FastAPI()
    app.include_router(api_router)
    register_exception_handlers(app)
    app.dependency_overrides[get_current_member] = lambda: _Member(room_id)
    app.dependency_overrides[get_nominatim_service] = lambda: fake
    return app


@pytest.mark.asyncio
async def test_api_search_and_link() -> None:
    room_id = uuid4()
    fake = FakeNominatim([{"name": "A", "address": "Q1", "latitude": 10.77, "longitude": 106.7}])
    transport = httpx.ASGITransport(app=_app(room_id, fake))
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
        r = await c.get(f"/api/v1/rooms/{room_id}/locate/search", params={"q": "quan 1", "city": "HCM"})
        assert r.status_code == 200
        assert r.json() == [{"name": "A", "address": "Q1", "latitude": 10.77, "longitude": 106.7}]

        r = await c.post(
            f"/api/v1/rooms/{room_id}/locate/link",
            json={"url": "https://www.google.com/maps/@10.77,106.70,17z"},
        )
        assert r.status_code == 200
        assert r.json() == {"latitude": 10.77, "longitude": 106.7, "name": None}

        # Khác phòng ⇒ 401
        r = await c.get(f"/api/v1/rooms/{uuid4()}/locate/search", params={"q": "quan 1"})
        assert r.status_code == 401

        # Truy vấn quá ngắn ⇒ 422, không gọi Nominatim
        before = len(fake.calls)
        r = await c.get(f"/api/v1/rooms/{room_id}/locate/search", params={"q": "a"})
        assert r.status_code == 422
        assert len(fake.calls) == before
