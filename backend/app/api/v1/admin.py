import hmac
from datetime import timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, status
from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db
from app.config import get_settings
from app.core.auth import (
    create_admin_token,
    hash_password,
    verify_admin_token,
    verify_password,
)
from app.core.exceptions import AppException, RoomNotFoundError
from app.core.time_utils import now_utc, now_vietnam, utc_to_vietnam
from app.core.traffic import get_in_memory_api_counts
from app.core.user_sessions import revoke_all_user_sessions
from app.domain.models.member import Member
from app.domain.models.place import Place
from app.domain.models.room import Room
from app.domain.models.room_message import RoomMessage
from app.domain.models.schedule import ScheduleItem
from app.domain.models.traffic import TrafficDaily
from app.domain.models.user import User
from app.domain.models.vote import Vote
from app.schemas.auth import (
    AdminCleanupRequest,
    AdminCleanupResponse,
    AdminDailyTrafficPoint,
    AdminLoginRequest,
    AdminLoginResponse,
    AdminOnlineRoomItem,
    AdminOverviewRealtime,
    AdminOverviewResponse,
    AdminOverviewSystem,
    AdminOverviewTotals,
    AdminRoomDetailResponse,
    AdminRoomItem,
    AdminRoomListResponse,
    AdminRoomMemberItem,
    AdminRoomPlaceItem,
    AdminUserListResponse,
    AdminUserUpdateRequest,
    UserResponse,
)
from app.services.websocket_manager import get_websocket_manager

router = APIRouter(prefix="/admin", tags=["Admin"])


def _extract_admin_token(
    x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> str | None:
    if x_admin_token:
        return x_admin_token.strip()
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


def require_admin(
    token: Annotated[str | None, Depends(_extract_admin_token)],
) -> str:
    username = verify_admin_token(token)
    if not username:
        raise AppException(
            code="ADMIN_UNAUTHORIZED",
            message="Phiên quản trị không hợp lệ hoặc đã hết hạn.",
            status_code=401,
        )
    return username


async def _build_room_items(
    session: AsyncSession,
    rooms: list[Room],
) -> list[AdminRoomItem]:
    if not rooms:
        return []
    room_ids = [r.id for r in rooms]

    member_counts = dict(
        (
            await session.execute(
                select(Member.room_id, func.count(Member.id))
                .where(Member.room_id.in_(room_ids))
                .group_by(Member.room_id)
            )
        ).all()
    )
    place_counts = dict(
        (
            await session.execute(
                select(Place.room_id, func.count(Place.id))
                .where(Place.room_id.in_(room_ids))
                .group_by(Place.room_id)
            )
        ).all()
    )
    vote_counts = dict(
        (
            await session.execute(
                select(Place.room_id, func.count(Vote.id))
                .join(Vote, Vote.place_id == Place.id)
                .where(Place.room_id.in_(room_ids))
                .group_by(Place.room_id)
            )
        ).all()
    )
    try:
        message_counts = dict(
            (
                await session.execute(
                    select(RoomMessage.room_id, func.count(RoomMessage.id))
                    .where(RoomMessage.room_id.in_(room_ids))
                    .group_by(RoomMessage.room_id)
                )
            ).all()
        )
    except SQLAlchemyError:
        message_counts = {}

    ws_manager = get_websocket_manager()
    return [
        AdminRoomItem(
            id=r.id,
            code=r.code,
            title=r.title,
            city=r.city,
            status=r.status,
            event_date=r.event_date,
            member_count=int(member_counts.get(r.id, 0)),
            place_count=int(place_counts.get(r.id, 0)),
            vote_count=int(vote_counts.get(r.id, 0)),
            message_count=int(message_counts.get(r.id, 0)),
            online_connections=ws_manager.get_active_room_count(r.id),
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in rooms
    ]


@router.post(
    "/login",
    response_model=AdminLoginResponse,
    status_code=status.HTTP_200_OK,
    summary="Đăng nhập trang quản trị /admin",
)
async def admin_login(
    payload: AdminLoginRequest,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AdminLoginResponse:
    settings = get_settings()
    username = payload.username.strip()

    # 1. Kiểm tra tài khoản quản trị mặc định (admin / password hoặc biến môi trường)
    default_ok = hmac.compare_digest(username, settings.ADMIN_USERNAME) and hmac.compare_digest(
        payload.password, settings.ADMIN_PASSWORD
    )
    if default_ok:
        return AdminLoginResponse(token=create_admin_token(username), username=username)

    # 2. Hỗ trợ thêm user trong DB được cấp quyền role='ADMIN'
    user = await session.scalar(
        select(User).where(func.lower(User.username) == username.lower())
    )
    if (
        user is not None
        and user.role == "ADMIN"
        and user.is_active
        and verify_password(payload.password, user.password_hash)
    ):
        user.last_login_at = now_utc()
        await session.flush()
        return AdminLoginResponse(
            token=create_admin_token(user.username), username=user.username
        )

    raise AppException(
        code="INVALID_CREDENTIALS",
        message="Sai tài khoản hoặc mật khẩu quản trị.",
        status_code=401,
    )


@router.get(
    "/overview",
    response_model=AdminOverviewResponse,
    status_code=status.HTTP_200_OK,
    summary="Tổng quan hệ thống, lượng truy cập và realtime",
)
async def get_admin_overview(
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AdminOverviewResponse:
    settings = get_settings()

    total_rooms = int(await session.scalar(select(func.count(Room.id))) or 0)
    active_rooms = int(
        await session.scalar(
            select(func.count(Room.id)).where(Room.status.notin_(["COMPLETED", "ARCHIVED"]))
        )
        or 0
    )
    total_users = int(await session.scalar(select(func.count(User.id))) or 0)
    active_users = int(
        await session.scalar(select(func.count(User.id)).where(User.is_active.is_(True))) or 0
    )
    total_members = int(await session.scalar(select(func.count(Member.id))) or 0)
    total_places = int(await session.scalar(select(func.count(Place.id))) or 0)
    total_votes = int(await session.scalar(select(func.count(Vote.id))) or 0)

    try:
        total_messages = int(await session.scalar(select(func.count(RoomMessage.id))) or 0)
    except SQLAlchemyError:
        total_messages = 0

    try:
        total_pois = int(await session.scalar(text("SELECT count(*) FROM pois")) or 0)
    except SQLAlchemyError:
        total_pois = 0

    city_rows = (await session.execute(select(Room.city, func.count(Room.id)).group_by(Room.city))).all()
    rooms_by_city = {str(city): int(cnt) for city, cnt in city_rows}

    status_rows = (
        await session.execute(select(Room.status, func.count(Room.id)).group_by(Room.status))
    ).all()
    rooms_by_status = {str(st): int(cnt) for st, cnt in status_rows}

    # Lượng truy cập 14 ngày gần nhất (kết hợp DB + bộ đếm API trong RAM)
    today_vn = now_vietnam().date()
    start_day = today_vn - timedelta(days=13)
    traffic_rows = (
        await session.scalars(
            select(TrafficDaily).where(TrafficDaily.day >= start_day).order_by(TrafficDaily.day.asc())
        )
    ).all()
    traffic_by_day = {row.day: row for row in traffic_rows}
    session_api_total, session_api_by_day = get_in_memory_api_counts()

    total_db_page_views = int(
        await session.scalar(select(func.coalesce(func.sum(TrafficDaily.page_views), 0))) or 0
    )
    total_db_api = int(
        await session.scalar(select(func.coalesce(func.sum(TrafficDaily.api_requests), 0))) or 0
    )

    # Đếm phòng tạo theo từng ngày trong 14 ngày gần nhất trực tiếp từ Room.created_at
    since_utc = now_utc() - timedelta(days=15)
    recent_room_dates = (
        await session.scalars(select(Room.created_at).where(Room.created_at >= since_utc))
    ).all()
    rooms_created_by_day: dict = {}
    for dt in recent_room_dates:
        if dt is not None:
            vn_day = utc_to_vietnam(dt).date()
            rooms_created_by_day[vn_day] = rooms_created_by_day.get(vn_day, 0) + 1

    daily_traffic: list[AdminDailyTrafficPoint] = []
    for offset in range(14):
        d = start_day + timedelta(days=offset)
        row = traffic_by_day.get(d)
        daily_traffic.append(
            AdminDailyTrafficPoint(
                day=d,
                page_views=row.page_views if row else 0,
                api_requests=(row.api_requests if row else 0) + session_api_by_day.get(d, 0),
                rooms_created=rooms_created_by_day.get(d, 0),
            )
        )

    # Realtime WebSocket stats
    ws_manager = get_websocket_manager()
    ws_rooms_map = ws_manager.get_live_stats()
    online_room_ids = list(ws_rooms_map.keys())
    online_meta: dict[UUID, Room] = {}
    if online_room_ids:
        found = (await session.scalars(select(Room).where(Room.id.in_(online_room_ids)))).all()
        online_meta = {r.id: r for r in found}

    online_rooms = [
        AdminOnlineRoomItem(
            room_id=rid,
            code=online_meta[rid].code if rid in online_meta else None,
            title=online_meta[rid].title if rid in online_meta else None,
            connections=count,
        )
        for rid, count in sorted(ws_rooms_map.items(), key=lambda x: x[1], reverse=True)
    ]

    recent_room_models = list(
        (await session.scalars(select(Room).order_by(Room.created_at.desc()).limit(5))).all()
    )
    recent_rooms = await _build_room_items(session, recent_room_models)

    recent_user_models = list(
        (await session.scalars(select(User).order_by(User.created_at.desc()).limit(5))).all()
    )
    recent_users = [UserResponse.model_validate(u) for u in recent_user_models]

    return AdminOverviewResponse(
        totals=AdminOverviewTotals(
            rooms=total_rooms,
            active_rooms=active_rooms,
            users=total_users,
            active_users=active_users,
            members=total_members,
            places=total_places,
            votes=total_votes,
            messages=total_messages,
            pois=total_pois,
            total_page_views=total_db_page_views,
            total_api_requests=total_db_api + session_api_total,
        ),
        realtime=AdminOverviewRealtime(
            active_ws_rooms=len(ws_rooms_map),
            active_ws_connections=sum(ws_rooms_map.values()),
            online_rooms=online_rooms,
        ),
        rooms_by_city=rooms_by_city,
        rooms_by_status=rooms_by_status,
        daily_traffic=daily_traffic,
        recent_rooms=recent_rooms,
        recent_users=recent_users,
        system=AdminOverviewSystem(
            app_env=settings.APP_ENV,
            places_provider=settings.PLACES_PROVIDER,
            routing_provider=settings.ROUTING_PROVIDER or "estimated",
            db_status="ok",
        ),
    )


@router.get(
    "/rooms",
    response_model=AdminRoomListResponse,
    status_code=status.HTTP_200_OK,
    summary="Danh sách toàn bộ phòng (có tìm kiếm & lọc)",
)
async def list_admin_rooms(
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
    q: str | None = Query(default=None, max_length=100),
    city: str | None = Query(default=None, max_length=10),
    room_status: str | None = Query(default=None, alias="status", max_length=20),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> AdminRoomListResponse:
    stmt = select(Room)
    count_stmt = select(func.count(Room.id))

    if q and q.strip():
        pattern = f"%{q.strip().lower()}%"
        cond = or_(func.lower(Room.code).like(pattern), func.lower(Room.title).like(pattern))
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)
    if city and city.strip():
        stmt = stmt.where(Room.city == city.strip().upper())
        count_stmt = count_stmt.where(Room.city == city.strip().upper())
    if room_status and room_status.strip():
        stmt = stmt.where(Room.status == room_status.strip().upper())
        count_stmt = count_stmt.where(Room.status == room_status.strip().upper())

    total = int(await session.scalar(count_stmt) or 0)
    rooms = list(
        (
            await session.scalars(
                stmt.order_by(Room.created_at.desc()).offset(offset).limit(limit)
            )
        ).all()
    )
    items = await _build_room_items(session, rooms)
    return AdminRoomListResponse(total=total, items=items)


@router.get(
    "/rooms/{room_id}",
    response_model=AdminRoomDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="Xem chi tiết 1 phòng trong trang Admin",
)
async def get_admin_room_detail(
    room_id: UUID,
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AdminRoomDetailResponse:
    room = await session.get(Room, room_id)
    if room is None:
        raise RoomNotFoundError(details={"room_id": str(room_id)})

    members = list(
        (
            await session.scalars(
                select(Member).where(Member.room_id == room_id).order_by(Member.joined_at.asc())
            )
        ).all()
    )
    places = list(
        (
            await session.scalars(
                select(Place).where(Place.room_id == room_id).order_by(Place.created_at.desc())
            )
        ).all()
    )

    place_ids = [p.id for p in places]
    vote_counts: dict[UUID, int] = {}
    if place_ids:
        vote_counts = {
            pid: int(cnt)
            for pid, cnt in (
                await session.execute(
                    select(Vote.place_id, func.count(Vote.id))
                    .where(Vote.place_id.in_(place_ids))
                    .group_by(Vote.place_id)
                )
            ).all()
        }

    schedule_count = int(
        await session.scalar(
            select(func.count(ScheduleItem.id)).where(ScheduleItem.room_id == room_id)
        )
        or 0
    )
    try:
        message_count = int(
            await session.scalar(
                select(func.count(RoomMessage.id)).where(RoomMessage.room_id == room_id)
            )
            or 0
        )
    except SQLAlchemyError:
        message_count = 0

    ws_manager = get_websocket_manager()
    return AdminRoomDetailResponse(
        id=room.id,
        code=room.code,
        title=room.title,
        description=room.description,
        city=room.city,
        status=room.status,
        event_date=room.event_date,
        start_minute=room.start_minute,
        end_minute=room.end_minute,
        budget_limit=room.budget_limit,
        online_connections=ws_manager.get_active_room_count(room.id),
        schedule_count=schedule_count,
        message_count=message_count,
        created_at=room.created_at,
        updated_at=room.updated_at,
        members=[
            AdminRoomMemberItem(
                id=m.id,
                nickname=m.nickname,
                role=m.role,
                is_active=m.is_active,
                has_origin=m.origin_lat is not None and m.origin_lng is not None,
                joined_at=m.joined_at,
            )
            for m in members
        ],
        places=[
            AdminRoomPlaceItem(
                id=p.id,
                name=p.name,
                address=p.address,
                category=p.category,
                status=p.status,
                vote_count=vote_counts.get(p.id, 0),
                created_at=p.created_at,
            )
            for p in places
        ],
    )


@router.delete(
    "/rooms/{room_id}",
    status_code=status.HTTP_200_OK,
    summary="Xóa vĩnh viễn một phòng và toàn bộ dữ liệu liên quan",
)
async def delete_admin_room(
    room_id: UUID,
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> dict[str, object]:
    room = await session.get(Room, room_id)
    if room is None:
        raise RoomNotFoundError(details={"room_id": str(room_id)})
    code = room.code
    await session.delete(room)
    await session.flush()
    return {"deleted": True, "room_id": str(room_id), "code": code}


@router.post(
    "/rooms/cleanup",
    response_model=AdminCleanupResponse,
    status_code=status.HTTP_200_OK,
    summary="Dọn phòng cũ hoặc phòng trống (hỗ trợ xem trước dry_run)",
)
async def cleanup_admin_rooms(
    payload: AdminCleanupRequest,
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AdminCleanupResponse:
    cutoff = now_utc() - timedelta(days=payload.older_than_days)
    candidates = list(
        (await session.scalars(select(Room).where(Room.updated_at <= cutoff))).all()
    )
    if payload.empty_only and candidates:
        cand_ids = [r.id for r in candidates]
        has_places = set(
            (
                await session.scalars(
                    select(Place.room_id).where(Place.room_id.in_(cand_ids)).distinct()
                )
            ).all()
        )
        candidates = [r for r in candidates if r.id not in has_places]

    codes = [r.code for r in candidates]
    deleted_count = 0
    if not payload.dry_run and candidates:
        cand_ids = [r.id for r in candidates]
        await session.execute(delete(Room).where(Room.id.in_(cand_ids)))
        await session.flush()
        deleted_count = len(cand_ids)

    return AdminCleanupResponse(
        dry_run=payload.dry_run,
        matched_count=len(candidates),
        deleted_count=deleted_count,
        room_codes=codes,
    )


@router.get(
    "/users",
    response_model=AdminUserListResponse,
    status_code=status.HTTP_200_OK,
    summary="Danh sách tài khoản người dùng đã đăng ký",
)
async def list_admin_users(
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
    q: str | None = Query(default=None, max_length=100),
    is_active: bool | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> AdminUserListResponse:
    stmt = select(User)
    count_stmt = select(func.count(User.id))

    if q and q.strip():
        pattern = f"%{q.strip().lower()}%"
        cond = or_(
            func.lower(User.username).like(pattern),
            func.lower(func.coalesce(User.display_name, "")).like(pattern),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)
    if is_active is not None:
        stmt = stmt.where(User.is_active.is_(is_active))
        count_stmt = count_stmt.where(User.is_active.is_(is_active))

    total = int(await session.scalar(count_stmt) or 0)
    users = list(
        (
            await session.scalars(
                stmt.order_by(User.created_at.desc()).offset(offset).limit(limit)
            )
        ).all()
    )
    return AdminUserListResponse(
        total=total,
        items=[UserResponse.model_validate(u) for u in users],
    )


@router.patch(
    "/users/{user_id}",
    response_model=UserResponse,
    status_code=status.HTTP_200_OK,
    summary="Chỉnh sửa thông tin tài khoản người dùng",
)
async def update_admin_user(
    user_id: UUID,
    payload: AdminUserUpdateRequest,
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> UserResponse:
    user = await session.get(User, user_id)
    if user is None:
        raise AppException(
            code="USER_NOT_FOUND",
            message="Không tìm thấy người dùng yêu cầu.",
            status_code=404,
            details={"user_id": str(user_id)},
        )

    if payload.username is not None:
        new_username = payload.username.strip()
        if len(new_username) < 2:
            raise AppException(
                code="VALIDATION_ERROR",
                message="Tên đăng nhập cần tối thiểu 2 ký tự.",
                status_code=422,
            )
        conflict = await session.scalar(
            select(User).where(
                func.lower(User.username) == new_username.lower(),
                User.id != user.id,
            )
        )
        if conflict is not None:
            raise AppException(
                code="USERNAME_TAKEN",
                message="Tên đăng nhập này đã được người khác sử dụng.",
                status_code=409,
            )
        user.username = new_username

    if payload.display_name is not None:
        user.display_name = payload.display_name.strip() or None

    if payload.role is not None:
        user.role = payload.role

    if payload.is_active is not None:
        user.is_active = payload.is_active
        if not payload.is_active:
            await revoke_all_user_sessions(session, user.id)

    if payload.password is not None:
        user.password_hash = hash_password(payload.password)

    user.updated_at = now_utc()
    await session.flush()
    await session.refresh(user)
    return UserResponse.model_validate(user)


@router.delete(
    "/users/{user_id}",
    status_code=status.HTTP_200_OK,
    summary="Xóa tài khoản người dùng",
)
async def delete_admin_user(
    user_id: UUID,
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> dict[str, object]:
    user = await session.get(User, user_id)
    if user is None:
        raise AppException(
            code="USER_NOT_FOUND",
            message="Không tìm thấy người dùng yêu cầu.",
            status_code=404,
            details={"user_id": str(user_id)},
        )
    await session.delete(user)
    await session.flush()
    return {"deleted": True, "user_id": str(user_id)}
