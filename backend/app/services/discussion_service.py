from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.rate_limiter import FocusChatRateLimiter, focus_chat_limiter
from app.domain.models.member import Member
from app.domain.models.room_message import RoomMessage, VenueNote
from app.repositories.discussion_repo import DiscussionRepository
from app.repositories.room_repo import RoomRepository
from app.schemas.discussion import (
    DEFAULT_HISTORY_LIMIT,
    MAX_HISTORY_LIMIT,
    MAX_SENDER_NAME_LENGTH,
    ChatMessageResponse,
    DiscussionError,
    RoomMessagesResponse,
    VenueNoteResponse,
    format_utc_iso,
    validate_chat_tag,
    validate_message_content,
    validate_note_content,
)


def _to_message_response(
    msg: RoomMessage,
    client_message_id: str | None = None,
) -> ChatMessageResponse:
    return ChatMessageResponse(
        id=str(msg.id),
        roomId=str(msg.room_id),
        targetId=str(msg.target_id),
        senderId=str(msg.sender_id),
        senderName=msg.sender_name,
        tag=msg.tag,
        content=msg.content,
        createdAt=format_utc_iso(msg.created_at) or "",
        clientMessageId=client_message_id,
    )


def _to_note_response(note: VenueNote, include_room_id: bool = False) -> VenueNoteResponse:
    return VenueNoteResponse(
        roomId=str(note.room_id) if include_room_id else None,
        venueId=str(note.venue_id),
        content=note.content,
        updatedBy=str(note.updated_by) if note.updated_by is not None else None,
        updatedAt=format_utc_iso(note.updated_at),
    )


class DiscussionService:
    """Service nghiệp vụ cho Focus Discussion theo từng quán (T2.1)."""

    def __init__(
        self,
        session: AsyncSession,
        rate_limiter: FocusChatRateLimiter | None = None,
    ) -> None:
        self.session = session
        self.room_repo = RoomRepository(session)
        self.repo = DiscussionRepository(session)
        self.rate_limiter = rate_limiter or focus_chat_limiter

    async def get_room_history(
        self,
        room_id: UUID,
        member: Member,
        limit: int = DEFAULT_HISTORY_LIMIT,
    ) -> RoomMessagesResponse:
        if member.room_id != room_id:
            raise DiscussionError("ROOM_FORBIDDEN", "Bạn không phải thành viên của phòng này.", 403)

        room = await self.room_repo.get_by_id(room_id)
        if room is None:
            raise DiscussionError("NOT_FOUND", "Không tìm thấy phòng.", 404)

        if limit < 1:
            raise DiscussionError("VALIDATION_ERROR", "Tham số limit phải là số nguyên dương.", 400)
        clamped_limit = min(limit, MAX_HISTORY_LIMIT)

        messages = await self.repo.list_room_messages(room_id, limit_per_venue=clamped_limit)
        notes = await self.repo.list_room_notes(room_id)
        venue_ids = await self.repo.list_room_venue_ids(room_id)

        notes_map: dict[str, VenueNoteResponse] = {
            str(vid): VenueNoteResponse(
                venueId=str(vid),
                content="",
                updatedBy=None,
                updatedAt=None,
            )
            for vid in venue_ids
        }
        for note in notes:
            notes_map[str(note.venue_id)] = _to_note_response(note, include_room_id=False)

        return RoomMessagesResponse(
            roomId=str(room_id),
            messages=[_to_message_response(m) for m in messages],
            notesByVenue=notes_map,
        )

    async def send_message(
        self,
        *,
        room_id: UUID,
        member: Member,
        target_id: UUID,
        raw_content: Any,
        raw_tag: Any = None,
        client_message_id: str | None = None,
    ) -> ChatMessageResponse:
        # 1. Xác thực thành viên thuộc phòng
        if member.room_id != room_id:
            raise DiscussionError("ROOM_FORBIDDEN", "Bạn không phải thành viên của phòng này.", 403)

        # 2. Xác thực quán thuộc đúng phòng
        venue = await self.repo.get_room_venue(room_id, target_id)
        if venue is None:
            raise DiscussionError("VENUE_NOT_IN_ROOM", "Quán không thuộc phòng hiện tại.", 404)

        # 3. Validate payload trước khi tính rate limit để tránh request sai làm cooldown vô lý
        content = validate_message_content(raw_content)
        tag = validate_chat_tag(raw_tag)

        # 4. Enforce rate limit 1 tin / 1.500ms / sender_id
        allowed, retry_after_ms = self.rate_limiter.check_and_record(str(member.id))
        if not allowed:
            raise DiscussionError(
                "RATE_LIMITED",
                "Bạn gửi hơi nhanh. Vui lòng thử lại sau.",
                429,
                retry_after_ms=retry_after_ms,
            )

        # 5. Snapshot sender_name server-side (tối đa 30 ký tự)
        sender_name = (member.nickname or "").strip()[:MAX_SENDER_NAME_LENGTH] or "Member"

        # 6. Insert + retention 50 tin/quán trong transaction
        message = await self.repo.create_message_with_retention(
            room_id=room_id,
            target_id=target_id,
            sender_id=member.id,
            sender_name=sender_name,
            tag=tag,
            content=content,
        )
        return _to_message_response(message, client_message_id=client_message_id)

    async def update_venue_note(
        self,
        *,
        room_id: UUID,
        member: Member,
        venue_id: UUID,
        raw_content: Any,
    ) -> VenueNoteResponse:
        if member.room_id != room_id:
            raise DiscussionError("ROOM_FORBIDDEN", "Bạn không phải thành viên của phòng này.", 403)

        venue = await self.repo.get_room_venue(room_id, venue_id)
        if venue is None:
            raise DiscussionError("VENUE_NOT_IN_ROOM", "Quán không thuộc phòng hiện tại.", 404)

        content = validate_note_content(raw_content)
        note = await self.repo.upsert_note(
            room_id=room_id,
            venue_id=venue_id,
            content=content,
            updated_by=member.id,
        )
        return _to_note_response(note, include_room_id=True)
