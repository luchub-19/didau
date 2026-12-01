"""Unit tests cho T2.1 Focus Discussion: validation, retention 50 tin, rate limit 1.500ms, quyền truy cập."""

from datetime import date

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.database import Base
from app.core.id_generator import generate_uuid
from app.core.rate_limiter import FocusChatRateLimiter
from app.domain.enums import MemberRole, PlaceCategory
from app.domain.models.member import Member
from app.domain.models.place import Place
from app.domain.models.room import Room
from app.schemas.discussion import (
    DiscussionError,
    validate_chat_tag,
    validate_message_content,
    validate_note_content,
)
from app.services.discussion_service import DiscussionService


async def _make_session():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    return engine, factory


def test_validation_unicode_and_tags() -> None:
    # 4000 ký tự tiếng Việt có dấu được chấp nhận
    msg_4000 = "ệ" * 4000
    assert len(validate_message_content(msg_4000)) == 4000

    with pytest.raises(DiscussionError) as exc_long:
        validate_message_content("ệ" * 4001)
    assert exc_long.value.code == "CONTENT_TOO_LONG"

    with pytest.raises(DiscussionError) as exc_empty:
        validate_message_content("   \r\n  ")
    assert exc_empty.value.code == "CONTENT_EMPTY"

    # Note tối đa 400 ký tự, cho phép rỗng để xóa
    assert validate_note_content("   ") == ""
    assert len(validate_note_content("ă" * 400)) == 400
    with pytest.raises(DiscussionError) as exc_note:
        validate_note_content("ă" * 401)
    assert exc_note.value.code == "CONTENT_TOO_LONG"

    # Tag enum
    assert validate_chat_tag(None) is None
    assert validate_chat_tag("food_drink") == "food_drink"
    assert validate_chat_tag("booking_time") == "booking_time"
    with pytest.raises(DiscussionError) as exc_tag:
        validate_chat_tag("invalid_tag")
    assert exc_tag.value.code == "INVALID_TAG"


def test_focus_rate_limiter_1500ms_and_ttl() -> None:
    limiter = FocusChatRateLimiter(min_interval_ms=1500, entry_ttl_seconds=10.0)
    ok1, retry1 = limiter.check_and_record("user-1", now_s=100.0)
    assert ok1 is True and retry1 == 0

    ok2, retry2 = limiter.check_and_record("user-1", now_s=100.8)
    assert ok2 is False and 690 <= retry2 <= 710

    ok3, retry3 = limiter.check_and_record("user-1", now_s=101.6)
    assert ok3 is True and retry3 == 0


@pytest.mark.asyncio
async def test_retention_50_per_venue_and_isolation() -> None:
    try:
        import aiosqlite  # noqa: F401
    except ImportError:
        pytest.skip("aiosqlite not installed")

    engine, factory = await _make_session()
    try:
        async with factory() as session:
            room_id = generate_uuid()
            other_room_id = generate_uuid()
            room = Room(id=room_id, code="T21001", title="Test", event_date=date(2026, 11, 30))
            other_room = Room(
                id=other_room_id, code="T21002", title="Other", event_date=date(2026, 11, 30)
            )
            member = Member(
                id=generate_uuid(),
                room_id=room_id,
                nickname="Bảo",
                role=MemberRole.HOST.value,
                token="tok-bao-t21",
            )
            outsider = Member(
                id=generate_uuid(),
                room_id=other_room_id,
                nickname="Lạ",
                role=MemberRole.MEMBER.value,
                token="tok-la-t21",
            )
            venue_a = Place(
                id=generate_uuid(),
                room_id=room_id,
                submitted_by_id=member.id,
                name="Galaxy Cinema",
                category=PlaceCategory.ENTERTAINMENT.value,
            )
            venue_b = Place(
                id=generate_uuid(),
                room_id=room_id,
                submitted_by_id=member.id,
                name="Highlands Coffee",
                category=PlaceCategory.DRINK.value,
            )
            foreign_venue = Place(
                id=generate_uuid(),
                room_id=other_room_id,
                submitted_by_id=outsider.id,
                name="Quán Khác",
                category=PlaceCategory.FOOD.value,
            )
            session.add_all([room, other_room, member, outsider, venue_a, venue_b, foreign_venue])
            await session.commit()

            # Dùng rate limiter interval 0 để test retention 51 tin nhanh
            service = DiscussionService(session, rate_limiter=FocusChatRateLimiter(min_interval_ms=0))

            # Gửi 2 tin vào venue_b trước
            await service.send_message(
                room_id=room_id, member=member, target_id=venue_b.id, raw_content="B-1"
            )
            await service.send_message(
                room_id=room_id, member=member, target_id=venue_b.id, raw_content="B-2"
            )

            # Gửi 51 tin vào venue_a
            for i in range(1, 52):
                await service.send_message(
                    room_id=room_id,
                    member=member,
                    target_id=venue_a.id,
                    raw_content=f"Msg {i}",
                    raw_tag="food_drink",
                )
            await session.commit()

            # Cập nhật note riêng cho từng quán
            await service.update_venue_note(
                room_id=room_id,
                member=member,
                venue_id=venue_a.id,
                raw_content="Ghi chú Galaxy",
            )
            await session.commit()

            history = await service.get_room_history(room_id, member, limit=150)
            msgs_a = [m for m in history.messages if m.targetId == str(venue_a.id)]
            msgs_b = [m for m in history.messages if m.targetId == str(venue_b.id)]

            assert len(msgs_a) == 50
            assert msgs_a[0].content == "Msg 2"
            assert msgs_a[-1].content == "Msg 51"
            assert len(msgs_b) == 2
            assert history.notesByVenue[str(venue_a.id)].content == "Ghi chú Galaxy"
            assert history.notesByVenue[str(venue_b.id)].content == ""

            # Outsider bị từ chối
            with pytest.raises(DiscussionError) as exc_out:
                await service.get_room_history(room_id, outsider)
            assert exc_out.value.code == "ROOM_FORBIDDEN"

            # Gửi vào quán không thuộc phòng bị từ chối
            with pytest.raises(DiscussionError) as exc_foreign:
                await service.send_message(
                    room_id=room_id,
                    member=member,
                    target_id=foreign_venue.id,
                    raw_content="Xin chào",
                )
            assert exc_foreign.value.code == "VENUE_NOT_IN_ROOM"
    finally:
        await engine.dispose()
