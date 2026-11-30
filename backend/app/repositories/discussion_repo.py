from collections import defaultdict
from uuid import UUID

from sqlalchemy import delete, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.id_generator import generate_uuid
from app.core.time_utils import now_utc
from app.domain.models.place import Place
from app.domain.models.room_message import RoomMessage, VenueNote
from app.schemas.discussion import MAX_MESSAGES_PER_VENUE


class DiscussionRepository:
    """Repository quản lý tin nhắn thảo luận (`room_messages`) và ghi chú quán (`venue_notes`)."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_room_venue(self, room_id: UUID, venue_id: UUID) -> Place | None:
        stmt = select(Place).where(Place.id == venue_id, Place.room_id == room_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_room_venue_ids(self, room_id: UUID) -> list[UUID]:
        stmt = select(Place.id).where(Place.room_id == room_id)
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def list_room_messages(
        self,
        room_id: UUID,
        limit_per_venue: int = 150,
    ) -> list[RoomMessage]:
        """Lấy lịch sử tin nhắn của toàn phòng trong 1 query, giới hạn `limit_per_venue` cho từng quán.

        Trả về sắp xếp ổn định theo `(created_at ASC, id ASC)`.
        """
        stmt = (
            select(RoomMessage)
            .where(RoomMessage.room_id == room_id)
            .order_by(desc(RoomMessage.created_at), desc(RoomMessage.id))
        )
        result = await self.session.execute(stmt)
        rows = list(result.scalars().all())

        # Áp dụng limit per target_id (không cắt ngang lịch sử của quán khác)
        per_venue: dict[UUID, list[RoomMessage]] = defaultdict(list)
        kept: list[RoomMessage] = []
        for msg in rows:
            bucket = per_venue[msg.target_id]
            if len(bucket) < limit_per_venue:
                bucket.append(msg)
                kept.append(msg)

        # Trả về thứ tự tăng dần ổn định (created_at ASC, id ASC)
        kept.sort(key=lambda m: (m.created_at, str(m.id)))
        return kept

    async def list_room_notes(self, room_id: UUID) -> list[VenueNote]:
        stmt = select(VenueNote).where(VenueNote.room_id == room_id)
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def create_message_with_retention(
        self,
        *,
        room_id: UUID,
        target_id: UUID,
        sender_id: UUID,
        sender_name: str,
        tag: str | None,
        content: str,
        max_per_venue: int = MAX_MESSAGES_PER_VENUE,
    ) -> RoomMessage:
        """Thêm tin nhắn và dọn còn tối đa `max_per_venue` tin mới nhất của `(room_id, target_id)` trong cùng transaction."""
        message = RoomMessage(
            id=generate_uuid(),
            room_id=room_id,
            target_id=target_id,
            sender_id=sender_id,
            sender_name=sender_name,
            tag=tag,
            content=content,
            created_at=now_utc(),
        )
        self.session.add(message)
        await self.session.flush()

        # Giữ lại đúng `max_per_venue` bản ghi mới nhất theo (created_at DESC, id DESC)
        keep_stmt = (
            select(RoomMessage.id)
            .where(RoomMessage.room_id == room_id, RoomMessage.target_id == target_id)
            .order_by(desc(RoomMessage.created_at), desc(RoomMessage.id))
            .limit(max_per_venue)
        )
        keep_result = await self.session.execute(keep_stmt)
        keep_ids = list(keep_result.scalars().all())

        if keep_ids:
            prune_stmt = delete(RoomMessage).where(
                RoomMessage.room_id == room_id,
                RoomMessage.target_id == target_id,
                RoomMessage.id.notin_(keep_ids),
            )
            await self.session.execute(prune_stmt)

        await self.session.flush()
        return message

    async def upsert_note(
        self,
        *,
        room_id: UUID,
        venue_id: UUID,
        content: str,
        updated_by: UUID,
    ) -> VenueNote:
        stmt = select(VenueNote).where(
            VenueNote.room_id == room_id,
            VenueNote.venue_id == venue_id,
        )
        result = await self.session.execute(stmt)
        existing = result.scalar_one_or_none()
        now = now_utc()
        if existing is not None:
            existing.content = content
            existing.updated_by = updated_by
            existing.updated_at = now
            await self.session.flush()
            return existing

        note = VenueNote(
            id=generate_uuid(),
            room_id=room_id,
            venue_id=venue_id,
            content=content,
            updated_by=updated_by,
            updated_at=now,
        )
        self.session.add(note)
        await self.session.flush()
        return note
