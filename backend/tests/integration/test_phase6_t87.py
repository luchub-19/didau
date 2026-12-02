"""T-87: ALGO-03 (`TRAVEL_TIME` mới, `GET /schedule/feasibility`) — Postgres thật, TestClient đồng bộ.

Thời gian đi: estimator Haversine thật (toạ độ fixture: Bến Thành → Nhà thờ = 3′) hoặc estimator giả số cố định.
"""

import asyncio
import json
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
PTS = {k: (v["lat"], v["lng"]) for k, v in FX["points"].items()}
SECRET = {"bao": (10.7626123, 106.6820456), "nam": (10.7950789, 106.7218321), "linh": (10.8015654, 106.6185987)}
FRIDAY, SATURDAY = "2026-11-20", "2026-11-21"


class ByPlace(ITravelTimeEstimator):
    """Thời gian đi tới quán theo toạ độ đích (mọi xuất phát như nhau); không có thì Haversine."""

    def __init__(self, table: dict[Coord, int]) -> None:
        self.table = table
        self._fallback = HaversineTravelEstimator()

    def leg(self, a: Coord, b: Coord, depart_at: datetime | None = None) -> Leg:
        if b in self.table:
            return Leg(self.table[b], 2.0)
        return self._fallback.leg(a, b)

    async def amatrix(
        self, origins: Sequence[Coord], dests: Sequence[Coord], depart_at: datetime | None = None
    ) -> list[list[Leg]]:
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
def by_place(monkeypatch: pytest.MonkeyPatch) -> ByPlace:
    est = ByPlace({})
    monkeypatch.setattr(algo_module, "get_travel_estimator", lambda: est)
    return est


def _room(client: TestClient, event_date: str = FRIDAY, **extra: Any) -> dict[str, Any]:
    res = client.post(
        "/api/v1/rooms",
        json={"title": "Phòng T-87", "event_date": event_date, "creator_nickname": "Host", "max_places_per_member": None, **extra},
    )
    assert res.status_code == 201, res.text
    data = res.json()
    client.created_rooms.append(data["room"]["id"])  # type: ignore[attr-defined]
    return {"id": data["room"]["id"], "code": data["room"]["code"], "host": {"id": data["creator_member"]["id"], "h": {H: data["member_token"]}, "token": data["member_token"]}}


def _join(client: TestClient, room: dict[str, Any], nickname: str) -> dict[str, Any]:
    res = client.post("/api/v1/rooms/join", json={"room_code": room["code"], "nickname": nickname})
    assert res.status_code == 200, res.text
    data = res.json()
    return {"id": data["member"]["id"], "h": {H: data["member_token"]}, "token": data["member_token"]}


def _share(client: TestClient, room: dict[str, Any], who: dict[str, Any], coord: Coord | None) -> None:
    lat, lng = coord if coord else (None, None)
    res = client.patch(f"/api/v1/rooms/{room['id']}/members/me", headers=who["h"], json={"origin_lat": lat, "origin_lng": lng})
    assert res.status_code == 200, res.text


def _place(client: TestClient, room: dict[str, Any], who: dict[str, Any], name: str, coord: Coord | None = None, **extra: Any) -> str:
    body: dict[str, Any] = {"name": name, "category": "FOOD", **extra}
    if coord is not None:
        body.update(latitude=coord[0], longitude=coord[1])
    res = client.post(f"/api/v1/rooms/{room['id']}/places", headers=who["h"], json=body)
    assert res.status_code == 201, res.text
    return res.json()["id"]


def _vote(client: TestClient, room: dict[str, Any], who: dict[str, Any], place_id: str) -> None:
    res = client.post(f"/api/v1/rooms/{room['id']}/places/{place_id}/votes", headers=who["h"], json={"vote_value": 1})
    assert res.status_code == 200, res.text


def _item(client: TestClient, room: dict[str, Any], who: dict[str, Any], place_id: str, start: int, end: int) -> dict[str, Any]:
    res = client.post(
        f"/api/v1/rooms/{room['id']}/schedule",
        headers=who["h"],
        json={"place_id": place_id, "day_offset": 0, "start_minute": start, "end_minute": end},
    )
    assert res.status_code == 201, res.text
    return res.json()


def _feasibility(client: TestClient, room: dict[str, Any], who: dict[str, Any]) -> dict[str, Any]:
    res = client.get(f"/api/v1/rooms/{room['id']}/schedule/feasibility", headers=who["h"])
    assert res.status_code == 200, res.text
    return res.json()


def _conflicts(client: TestClient, room: dict[str, Any], who: dict[str, Any]) -> list[dict[str, Any]]:
    res = client.get(f"/api/v1/rooms/{room['id']}/conflicts", headers=who["h"])
    assert res.status_code == 200, res.text
    return res.json()


def _drain_until_pong(ws: Any) -> list[dict[str, Any]]:
    ws.send_json({"type": "PING", "payload": {}})
    out: list[dict[str, Any]] = []
    for _ in range(120):
        msg = ws.receive_json()
        out.append(msg)
        if msg["type"] == "PONG":
            return out
    raise AssertionError("Không nhận được PONG")


def _no_secret(obj: Any) -> None:
    text = json.dumps(obj, ensure_ascii=False)
    for lat, lng in SECRET.values():
        assert str(lat) not in text and str(lng) not in text


def _move(client: TestClient, room: dict[str, Any], who: dict[str, Any], items: list[dict[str, Any]], **starts: tuple[int, int]) -> None:
    """PUT bulk; `starts` = {item_key: (start, end)} với key 'i0', 'i1'…"""
    payload = []
    for idx, it in enumerate(items):
        start, end = starts.get(f"i{idx}", (it["start_minute"], it["end_minute"]))
        payload.append({"id": it["id"], "day_offset": 0, "start_minute": start, "end_minute": end, "order_index": idx, "note": None})
    res = client.put(f"/api/v1/rooms/{room['id']}/schedule", headers=who["h"], json={"items": payload})
    assert res.status_code == 200, res.text


# ── ALGO-03 ─────────────────────────────────────────────────────────────────────────────────────────
def test_feasibility_and_new_travel_time_params(client: TestClient) -> None:
    room = _room(client, FRIDAY)
    host = room["host"]
    a = _place(client, room, host, "Bến Thành", PTS["ben_thanh"])
    b = _place(client, room, host, "Nhà thờ", PTS["nha_tho"])
    c = _place(client, room, host, "Không toạ độ")
    i0 = _item(client, room, host, a, 1080, 1140)  # 18:00–19:00
    i1 = _item(client, room, host, b, 1150, 1210)  # 19:10 (khe 10′, rời 19:00 thứ Sáu = cao điểm)
    i2 = _item(client, room, host, c, 1230, 1290)
    items = [i0, i1, i2]

    f = _feasibility(client, room, host)
    assert (f["window_min"], f["item_count"], f["unknown_leg_count"]) == (360, 3, 1)
    (leg,) = f["legs"]
    assert leg["from_item_id"] == i0["id"] and leg["to_item_id"] == i1["id"]
    assert (leg["eta_min"], leg["margin_min"], leg["buffer_min"], leg["gap_min"], leg["slack_min"]) == (3, 5, 5, 10, -3)
    assert leg["risk"] == "SOFT_CONFLICT" and leg["peak"] is True and leg["source"] == "ESTIMATE"
    assert f["required_total_min"] == 180 + 13 and f["buffer_total_min"] == 360 - 193
    assert f["is_feasible"] is True and f["estimated"] is True  # SOFT không làm kế hoạch bất khả thi

    travel = [x for x in _conflicts(client, room, host) if x["rule_code"] == "TRAVEL_TIME"]
    assert len(travel) == 1 and travel[0]["level"] == "WARNING"
    p = travel[0]["params"]
    assert {k: p[k] for k in ("eta_min", "margin_min", "buffer_min", "gap_min", "slack_min", "risk", "peak")} == {
        "eta_min": 3, "margin_min": 5, "buffer_min": 5, "gap_min": 10, "slack_min": -3, "risk": "SOFT_CONFLICT", "peak": True,
    }
    assert p["source"] == "ESTIMATE" and p["estimated"] is True and "travel_min" not in p
    assert p["place_names"] == ["Bến Thành", "Nhà thờ"] and p["distance_km"] == 1.07

    # Khe 2′ < đi 3′ → HIGH_RISK → kế hoạch bất khả thi
    _move(client, room, host, items, i1=(1142, 1202))
    f = _feasibility(client, room, host)
    assert f["legs"][0]["risk"] == "HIGH_RISK" and f["is_feasible"] is False
    assert [x["params"]["risk"] for x in _conflicts(client, room, host) if x["rule_code"] == "TRAVEL_TIME"] == ["HIGH_RISK"]

    # Khe 13′ → SAFE, không còn cảnh báo
    _move(client, room, host, items, i1=(1153, 1213))
    assert _feasibility(client, room, host)["legs"][0]["risk"] == "SAFE"
    assert not [x for x in _conflicts(client, room, host) if x["rule_code"] == "TRAVEL_TIME"]

    # CR-07: chồng giờ chỉ TIME_OVERLAP; feasibility đánh HIGH_RISK cho cặp đó
    _move(client, room, host, items, i1=(1110, 1170))
    codes = [x["rule_code"] for x in _conflicts(client, room, host)]
    assert "TIME_OVERLAP" in codes and "TRAVEL_TIME" not in codes
    f = _feasibility(client, room, host)
    assert f["legs"][0]["gap_min"] == -30 and f["legs"][0]["risk"] == "HIGH_RISK" and f["is_feasible"] is False


def test_feasibility_saturday_has_no_peak_margin(client: TestClient, by_place: ByPlace) -> None:
    room = _room(client, SATURDAY)
    host = room["host"]
    a = _place(client, room, host, "A", PTS["ben_thanh"])
    b = _place(client, room, host, "B", PTS["nha_tho"])
    by_place.table[PTS["nha_tho"]] = 20
    _item(client, room, host, a, 1020, 1080)
    _item(client, room, host, b, 1110, 1170)  # khe 30′, đi 20′ + 5 + 5 = 30 → dư 0
    (leg,) = _feasibility(client, room, host)["legs"]
    assert (leg["peak"], leg["margin_min"], leg["slack_min"], leg["risk"]) == (False, 5, 0, "SAFE")


def test_feasibility_empty_schedule_and_access(client: TestClient) -> None:
    room = _room(client)
    f = _feasibility(client, room, room["host"])
    assert f == {
        "window_min": 360, "required_total_min": 0, "buffer_total_min": 360, "is_feasible": True, "legs": [],
        "estimated": False, "item_count": 0, "unknown_leg_count": 0,
    }
    other = _room(client)
    res = client.get(f"/api/v1/rooms/{room['id']}/schedule/feasibility", headers=other["host"]["h"])
    assert res.status_code == 401  # cùng quy ước với các endpoint thuật toán của T-86

