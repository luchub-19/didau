from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_member, get_db
from app.core.time_utils import now_utc
from app.domain.models.member import Member
from app.schemas.discussion import (
    DEFAULT_HISTORY_LIMIT,
    DiscussionError,
    RoomMessagesResponse,
    UpdateVenueNoteRequest,
    VenueNoteResponse,
)
from app.services.discussion_service import DiscussionService
from app.services.websocket_manager import get_websocket_manager

router = APIRouter(prefix="/rooms/{room_id}", tags=["Discussions"])


@router.get("/messages", response_model=RoomMessagesResponse)
async def get_room_messages(
    room_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_member: Annotated[Member, Depends(get_current_member)],
    limit: Annotated[str | None, Query()] = None,
) -> RoomMessagesResponse:
    """Tải toàn bộ lịch sử tin nhắn và ghi chú của các quán trong phòng bằng 1 HTTP request (T2.1)."""
    parsed_limit = DEFAULT_HISTORY_LIMIT
    if limit is not None:
        try:
            parsed_limit = int(limit)
        except ValueError as exc:
            raise DiscussionError(
                "VALIDATION_ERROR",
                "Tham số limit phải là số nguyên dương.",
                400,
            ) from exc

    service = DiscussionService(db)
    return await service.get_room_history(room_id, current_member, limit=parsed_limit)


@router.patch("/venues/{venue_id}/note", response_model=VenueNoteResponse)
async def update_venue_note(
    room_id: UUID,
    venue_id: UUID,
    body: UpdateVenueNoteRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_member: Annotated[Member, Depends(get_current_member)],
) -> VenueNoteResponse:
    """Cập nhật ghi chú chung (tối đa 400 ký tự) cho từng quán và đồng bộ realtime `note:updated` (T2.1)."""
    service = DiscussionService(db)
    note_resp = await service.update_venue_note(
        room_id=room_id,
        member=current_member,
        venue_id=venue_id,
        raw_content=body.content,
    )
    # Commit DB trước khi phát sự kiện realtime
    await db.commit()

    await get_websocket_manager().broadcast_to_room(
        room_id,
        {
            "type": "note:updated",
            "payload": {
                "roomId": str(room_id),
                "targetId": note_resp.venueId,
                "content": note_resp.content,
                "updatedBy": note_resp.updatedBy,
                "updatedAt": note_resp.updatedAt,
            },
            "ts": int(now_utc().timestamp() * 1000),
        },
    )
    return note_resp
