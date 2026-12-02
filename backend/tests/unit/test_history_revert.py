import os
from datetime import date

import pytest
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.v1.history import RevertHistoryRequest, revert_room_history
from app.core.database import Base
from app.core.id_generator import generate_uuid
from app.domain.enums import MemberRole, PlaceCategory, PlaceStatus
from app.domain.models.member import Member
from app.domain.models.place import Place
from app.domain.models.room import Room
from app.domain.models.room_history import RoomHistory
from app.domain.models.schedule import ScheduleItem


async def _make_session_factory() -> tuple[object, async_sessionmaker[AsyncSession], bool]:
    try:
        import aiosqlite  # noqa: F401

        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        return engine, async_sessionmaker(engine, expire_on_commit=False), True
    except ImportError:
        db_url = os.environ.get("DATABASE_URL")
        if not db_url:
            pytest.skip("aiosqlite and DATABASE_URL are both unavailable")
        engine = create_async_engine(db_url)
        return engine, async_sessionmaker(engine, expire_on_commit=False), False


@pytest.mark.asyncio
async def test_revert_schedule_non_destructive_and_reversible() -> None:
    """Quay lại mốc trước khi thêm KFC → mất KFC nhưng giữ nguyên lịch sử, rồi quay lại mốc reverted → KFC trở lại."""
    engine, factory, is_memory = await _make_session_factory()
    room_id = generate_uuid()
    try:
        async with factory() as db:
            room = Room(
                id=room_id,
                code=f"R{str(room_id)[:5].upper()}",
                title="Test Revert",
                event_date=date(2026, 12, 2),
                start_minute=1020,
                end_minute=1380,
            )
            member = Member(
                id=generate_uuid(),
                room_id=room_id,
                nickname="hacksapweb",
                role=MemberRole.HOST.value,
                token=f"tok-rev-{room_id}",
            )
            place_a = Place(
                id=generate_uuid(),
                room_id=room_id,
                submitted_by_id=member.id,
                name="Vạn Hạnh Mall",
                category=PlaceCategory.SHOPPING.value,
                status=PlaceStatus.ACCEPTED.value,
            )
            place_kfc = Place(
                id=generate_uuid(),
                room_id=room_id,
                submitted_by_id=member.id,
                name="KFC",
                category=PlaceCategory.FOOD.value,
                status=PlaceStatus.ACCEPTED.value,
            )
            db.add_all([room, member, place_a, place_kfc])
            await db.flush()

            # Trạng thái hiện tại: có Vạn Hạnh Mall + KFC
            item_a = ScheduleItem(
                id=generate_uuid(),
                room_id=room_id,
                place_id=place_a.id,
                day_offset=0,
                start_minute=1020,
                end_minute=1080,
                order_index=0,
            )
            item_kfc = ScheduleItem(
                id=generate_uuid(),
                room_id=room_id,
                place_id=place_kfc.id,
                day_offset=0,
                start_minute=1290,
                end_minute=1380,
                order_index=1,
            )
            db.add_all([item_a, item_kfc])

            # Mốc lịch sử thêm KFC (before_snapshot chỉ có Vạn Hạnh Mall)
            hist_add_kfc = RoomHistory(
                id=generate_uuid(),
                room_id=room_id,
                member_id=member.id,
                actor_nickname=member.nickname,
                action_type="schedule_changed",
                summary='Thêm "KFC" vào lịch (21:30–23:00)',
                details={
                    "kind": "add",
                    "before_snapshot": {
                        "schedule_items": [
                            {
                                "place_id": str(place_a.id),
                                "day_offset": 0,
                                "start_minute": 1020,
                                "end_minute": 1080,
                                "order_index": 0,
                                "note": None,
                            }
                        ]
                    },
                },
            )
            db.add(hist_add_kfc)
            await db.commit()

            # 1. Quay lại trạng thái ngay trước khi thêm KFC
            res1 = await revert_room_history(
                room_id=room_id,
                history_id=hist_add_kfc.id,
                payload=RevertHistoryRequest(),
                db=db,
                current_member=member,
            )
            assert res1.schedule_restored is True
            assert res1.entry.action_type == "reverted"
            assert 'Thêm "KFC" vào lịch (21:30–23:00)' in res1.entry.summary

            items_after_1 = (
                await db.execute(select(ScheduleItem).where(ScheduleItem.room_id == room_id))
            ).scalars().all()
            assert [it.place_id for it in items_after_1] == [place_a.id]

            # Lịch sử KHÔNG bị xoá: phải còn nguyên mốc cũ + mốc reverted mới (tổng 2)
            all_hist_1 = (
                await db.execute(select(RoomHistory).where(RoomHistory.room_id == room_id))
            ).scalars().all()
            assert len(all_hist_1) == 2

            # 2. Nếu lỡ quay quá đà → bấm quay lại chính mốc reverted vừa tạo để về lại trạng thái có KFC!
            res2 = await revert_room_history(
                room_id=room_id,
                history_id=res1.entry.id,
                payload=RevertHistoryRequest(),
                db=db,
                current_member=member,
            )
            assert res2.schedule_restored is True
            items_after_2 = (
                await db.execute(
                    select(ScheduleItem)
                    .where(ScheduleItem.room_id == room_id)
                    .order_by(ScheduleItem.start_minute)
                )
            ).scalars().all()
            assert [it.place_id for it in items_after_2] == [place_a.id, place_kfc.id]

            all_hist_2 = (
                await db.execute(select(RoomHistory).where(RoomHistory.room_id == room_id))
            ).scalars().all()
            assert len(all_hist_2) == 3
    finally:
        if not is_memory:
            async with factory() as db:
                await db.execute(delete(Room).where(Room.id == room_id))
                await db.commit()
        await engine.dispose()
