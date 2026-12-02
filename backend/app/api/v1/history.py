import logging
from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import ensure_room_access, get_current_member, get_db
from app.core.time_utils import now_utc
from app.domain.models.member import Member
from app.domain.models.room_history import RoomHistory
from app.services.websocket_manager import get_websocket_manager

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/rooms/{room_id}/history", tags=["Room History"])

HistoryActionType = Literal["place_deleted", "activity_reordered", "schedule_changed"]


class CreateHistoryRequest(BaseModel):
    """Payload ghi lại 1 mốc lịch sử trong phòng."""

    action_type: HistoryActionType
    summary: str = Field(..., min_length=1, max_length=300)
    details: dict[str, Any] | None = None


class HistoryEntryResponse(BaseModel):
    """Một mục lịch sử thay đổi trong phòng."""

    id: UUID
    room_id: UUID
    member_id: UUID | None = None
    actor_nickname: str
    actor_avatar_url: str | None = None
    action_type: str
    summary: str
    details: dict[str, Any] | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


@router.get("", response_model=list[HistoryEntryResponse], summary="Lấy lịch sử chỉnh sửa phòng")
async def list_room_history(
    room_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_member: Annotated[Member, Depends(get_current_member)],
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
) -> list[HistoryEntryResponse]:
    """Trả danh sách lịch sử thao tác mới nhất trước (tối đa 200 mục)."""
    ensure_room_access(current_member, room_id)
    stmt = (
        select(RoomHistory)
        .where(RoomHistory.room_id == room_id)
        .order_by(desc(RoomHistory.created_at))
        .limit(limit)
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [HistoryEntryResponse.model_validate(row) for row in rows]


@router.post(
    "",
    response_model=HistoryEntryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Ghi nhận lịch sử thao tác trong phòng",
)
async def create_room_history(
    room_id: UUID,
    payload: CreateHistoryRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_member: Annotated[Member, Depends(get_current_member)],
) -> HistoryEntryResponse:
    """Lưu lịch sử thao tác và phát realtime tới cả phòng."""
    ensure_room_access(current_member, room_id)
    entry = RoomHistory(
        room_id=room_id,
        member_id=current_member.id,
        actor_nickname=current_member.nickname,
        actor_avatar_url=current_member.avatar_url,
        action_type=payload.action_type,
        summary=payload.summary.strip(),
        details=payload.details,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)

    resp = HistoryEntryResponse.model_validate(entry)
    try:
        await get_websocket_manager().broadcast_to_room(
            str(room_id),
            {
                "type": "HISTORY_ADDED",
                "payload": {"entry": resp.model_dump(mode="json")},
                "ts": int(now_utc().timestamp() * 1000),
            },
        )
    except Exception:
        logger.exception("Không phát được HISTORY_ADDED cho phòng %s", room_id)
    return resp
