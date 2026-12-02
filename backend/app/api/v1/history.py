import logging
from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import ensure_room_access, get_current_member, get_db
from app.core.id_generator import generate_uuid
from app.core.time_utils import now_utc
from app.domain.enums import PlaceCategory, PlaceSource, PlaceStatus
from app.domain.models.member import Member
from app.domain.models.place import Place
from app.domain.models.room_history import RoomHistory
from app.domain.models.schedule import ScheduleItem
from app.services.websocket_manager import get_websocket_manager

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/rooms/{room_id}/history", tags=["Room History"])

HistoryActionType = Literal[
    "place_deleted",
    "activity_reordered",
    "schedule_changed",
    "reverted",
]


class CreateHistoryRequest(BaseModel):
    """Payload ghi lại 1 mốc lịch sử trong phòng."""

    action_type: HistoryActionType
    summary: str = Field(..., min_length=1, max_length=300)
    details: dict[str, Any] | None = None


class RevertHistoryRequest(BaseModel):
    """Payload quay lại trạng thái trước một mốc lịch sử (không xoá lịch sử sau đó)."""

    summary: str | None = Field(default=None, max_length=300)
    current_activities: list[dict[str, Any]] | None = None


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


class RevertHistoryResponse(BaseModel):
    """Kết quả quay lại một mốc lịch sử."""

    entry: HistoryEntryResponse
    schedule_restored: bool = False
    place_restored: bool = False
    place_removed_id: str | None = None
    restored_activities: list[dict[str, Any]] | None = None


async def _snapshot_schedule(db: AsyncSession, room_id: UUID) -> list[dict[str, Any]]:
    stmt = (
        select(ScheduleItem)
        .where(ScheduleItem.room_id == room_id)
        .order_by(ScheduleItem.day_offset, ScheduleItem.start_minute, ScheduleItem.order_index)
    )
    items = (await db.execute(stmt)).scalars().all()
    return [
        {
            "place_id": str(it.place_id),
            "day_offset": it.day_offset,
            "start_minute": it.start_minute,
            "end_minute": it.end_minute,
            "order_index": it.order_index,
            "note": it.note,
        }
        for it in items
    ]


def _place_to_snapshot(place: Place) -> dict[str, Any]:
    return {
        "id": str(place.id),
        "name": place.name,
        "address": place.address,
        "latitude": place.latitude,
        "longitude": place.longitude,
        "category": place.category,
        "status": place.status,
        "url": place.url,
        "notes": place.notes,
        "estimated_cost": place.estimated_cost,
        "open_minute": place.open_minute,
        "close_minute": place.close_minute,
        "source": place.source,
        "external_id": place.external_id,
        "google_place_id": place.google_place_id,
        "cuisine": place.cuisine,
        "brand_key": place.brand_key,
        "opening_hours_raw": place.opening_hours_raw,
        "submitted_by_id": str(place.submitted_by_id),
    }


def _safe_uuid(value: Any) -> UUID | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        return UUID(value)
    except ValueError:
        return None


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


@router.post(
    "/{history_id}/revert",
    response_model=RevertHistoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Quay lại trạng thái ngay trước một mốc lịch sử (không xoá lịch sử sau đó)",
)
async def revert_room_history(
    room_id: UUID,
    history_id: UUID,
    payload: RevertHistoryRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_member: Annotated[Member, Depends(get_current_member)],
) -> RevertHistoryResponse:
    """Khôi phục trạng thái ngay trước mốc `history_id` và ghi thêm một mốc `reverted` mới."""
    ensure_room_access(current_member, room_id)

    target = (
        await db.execute(
            select(RoomHistory).where(
                RoomHistory.id == history_id,
                RoomHistory.room_id == room_id,
            )
        )
    ).scalar_one_or_none()
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy mốc lịch sử cần quay lại.",
        )

    details = target.details if isinstance(target.details, dict) else {}
    before_snap = details.get("before_snapshot")
    current_schedule = await _snapshot_schedule(db, room_id)
    undo_snapshot: dict[str, Any] = {}
    if payload.current_activities is not None:
        undo_snapshot["activities"] = payload.current_activities

    schedule_restored = False
    place_restored = False
    restored_place_obj: Place | None = None
    place_removed_id: str | None = None
    restored_activities: list[dict[str, Any]] | None = None

    if isinstance(before_snap, dict):
        # 1. Khôi phục quán đã bị xoá (nếu có)
        restore_place = before_snap.get("restore_place")
        if isinstance(restore_place, dict) and restore_place.get("name"):
            orig_id = _safe_uuid(restore_place.get("id")) or generate_uuid()
            existing_place = (
                await db.execute(
                    select(Place).where(Place.id == orig_id, Place.room_id == room_id)
                )
            ).scalar_one_or_none()
            if existing_place is None:
                sub_id = _safe_uuid(restore_place.get("submitted_by_id"))
                if sub_id is not None:
                    member_exists = (
                        await db.execute(select(Member.id).where(Member.id == sub_id))
                    ).scalar_one_or_none()
                    if member_exists is None:
                        sub_id = current_member.id
                else:
                    sub_id = current_member.id

                new_place = Place(
                    id=orig_id,
                    room_id=room_id,
                    submitted_by_id=sub_id,
                    name=str(restore_place["name"])[:255],
                    address=restore_place.get("address"),
                    latitude=restore_place.get("latitude"),
                    longitude=restore_place.get("longitude"),
                    category=restore_place.get("category") or PlaceCategory.OTHER.value,
                    status=restore_place.get("status") or PlaceStatus.PROPOSED.value,
                    url=restore_place.get("url"),
                    notes=restore_place.get("notes"),
                    estimated_cost=restore_place.get("estimated_cost") or 0,
                    open_minute=restore_place.get("open_minute"),
                    close_minute=restore_place.get("close_minute"),
                    source=restore_place.get("source") or PlaceSource.MANUAL.value,
                    external_id=restore_place.get("external_id"),
                    google_place_id=restore_place.get("google_place_id"),
                    cuisine=restore_place.get("cuisine"),
                    brand_key=restore_place.get("brand_key"),
                    opening_hours_raw=restore_place.get("opening_hours_raw"),
                )
                db.add(new_place)
                await db.flush()
                restored_place_obj = new_place
                place_restored = True
            undo_snapshot["remove_place_id"] = str(orig_id)

        # 2. Xoá lại quán vừa được khôi phục (khi quay lại một mốc reverted của place_deleted)
        remove_place_id = _safe_uuid(before_snap.get("remove_place_id"))
        if remove_place_id is not None:
            existing_place = (
                await db.execute(
                    select(Place).where(Place.id == remove_place_id, Place.room_id == room_id)
                )
            ).scalar_one_or_none()
            if existing_place is not None:
                undo_snapshot["restore_place"] = _place_to_snapshot(existing_place)
                await db.delete(existing_place)
                await db.flush()
                place_removed_id = str(remove_place_id)

        # 3. Khôi phục danh sách lịch trình
        snap_schedule = before_snap.get("schedule_items")
        if isinstance(snap_schedule, list):
            undo_snapshot["schedule_items"] = current_schedule
            await db.execute(delete(ScheduleItem).where(ScheduleItem.room_id == room_id))
            valid_place_ids = set(
                (await db.execute(select(Place.id).where(Place.room_id == room_id)))
                .scalars()
                .all()
            )
            for idx, item_data in enumerate(snap_schedule):
                if not isinstance(item_data, dict):
                    continue
                pid = _safe_uuid(item_data.get("place_id"))
                if pid is None or pid not in valid_place_ids:
                    continue
                start_m = int(item_data.get("start_minute", 0))
                end_m = int(item_data.get("end_minute", 0))
                if not (0 <= start_m < end_m <= 1439):
                    continue
                day_off = max(0, int(item_data.get("day_offset", 0)))
                order_idx = int(item_data.get("order_index", idx))
                note_val = item_data.get("note")
                db.add(
                    ScheduleItem(
                        id=generate_uuid(),
                        room_id=room_id,
                        place_id=pid,
                        day_offset=day_off,
                        start_minute=start_m,
                        end_minute=end_m,
                        order_index=order_idx,
                        note=str(note_val) if note_val is not None else None,
                    )
                )
            schedule_restored = True

        # 4. Khôi phục danh sách chặng hoạt động (trả về cho frontend đồng bộ)
        snap_activities = before_snap.get("activities")
        if isinstance(snap_activities, list):
            restored_activities = snap_activities
    elif details.get("kind") == "add" and _safe_uuid(details.get("itemId")) is not None:
        # Fallback cho mốc lịch sử cũ trước khi lưu before_snapshot
        legacy_item_id = _safe_uuid(details.get("itemId"))
        undo_snapshot["schedule_items"] = current_schedule
        await db.execute(
            delete(ScheduleItem).where(
                ScheduleItem.id == legacy_item_id,
                ScheduleItem.room_id == room_id,
            )
        )
        schedule_restored = True
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mốc lịch sử này chưa có bản sao lưu để quay lại.",
        )

    # Ghi thêm 1 mốc mới kiểu `reverted`, KHÔNG xoá bất kỳ mốc lịch sử nào trước hoặc sau đó
    default_time_str = target.created_at.strftime("%H:%M · %d/%m")
    summary_text = (
        payload.summary.strip()
        if payload.summary and payload.summary.strip()
        else f"{current_member.nickname} đã quay lại lịch sử trước khi [{target.summary}] ({default_time_str})"
    )[:300]

    revert_entry = RoomHistory(
        room_id=room_id,
        member_id=current_member.id,
        actor_nickname=current_member.nickname,
        actor_avatar_url=current_member.avatar_url,
        action_type="reverted",
        summary=summary_text,
        details={
            "reverted_entry_id": str(target.id),
            "reverted_summary": target.summary,
            "reverted_at": target.created_at.isoformat(),
            "before_snapshot": undo_snapshot,
        },
    )
    db.add(revert_entry)
    await db.commit()
    await db.refresh(revert_entry)

    resp_entry = HistoryEntryResponse.model_validate(revert_entry)
    ws_mgr = get_websocket_manager()
    ts_ms = int(now_utc().timestamp() * 1000)

    try:
        if place_restored and restored_place_obj is not None:
            await ws_mgr.broadcast_to_room(
                str(room_id),
                {
                    "type": "PLACE_ADDED",
                    "payload": {
                        "place_id": str(restored_place_obj.id),
                        "name": restored_place_obj.name,
                    },
                    "ts": ts_ms,
                },
            )
        if place_removed_id is not None:
            await ws_mgr.broadcast_to_room(
                str(room_id),
                {
                    "type": "PLACE_DELETED",
                    "payload": {"place_id": place_removed_id},
                    "ts": ts_ms,
                },
            )
        if schedule_restored:
            latest_items = (
                (
                    await db.execute(
                        select(ScheduleItem)
                        .options(selectinload(ScheduleItem.place))
                        .where(ScheduleItem.room_id == room_id)
                        .order_by(
                            ScheduleItem.day_offset,
                            ScheduleItem.start_minute,
                            ScheduleItem.order_index,
                        )
                    )
                )
                .scalars()
                .all()
            )
            schedule_dicts = [
                {
                    "id": str(s.id),
                    "place_id": str(s.place_id),
                    "place_name": s.place.name if getattr(s, "place", None) else "",
                    "day_offset": s.day_offset,
                    "start_minute": s.start_minute,
                    "end_minute": s.end_minute,
                    "order_index": s.order_index,
                    "note": s.note,
                }
                for s in latest_items
            ]
            await ws_mgr.broadcast_to_room(
                str(room_id),
                {
                    "type": "SCHEDULE_UPDATED",
                    "payload": {"items": schedule_dicts},
                    "ts": ts_ms,
                },
            )
        await ws_mgr.broadcast_to_room(
            str(room_id),
            {
                "type": "HISTORY_ADDED",
                "payload": {"entry": resp_entry.model_dump(mode="json")},
                "ts": ts_ms,
            },
        )
    except Exception:
        logger.exception("Không phát được sự kiện WS sau khi quay lại lịch sử phòng %s", room_id)

    return RevertHistoryResponse(
        entry=resp_entry,
        schedule_restored=schedule_restored,
        place_restored=place_restored,
        place_removed_id=place_removed_id,
        restored_activities=restored_activities,
    )
