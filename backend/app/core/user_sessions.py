from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import generate_session_token
from app.core.time_utils import now_utc
from app.domain.models.user import User, UserSession

SESSION_TTL_DAYS = 90


def as_utc(dt: datetime | None) -> datetime | None:
    """Chuẩn hoá datetime naive (ví dụ từ SQLite test) sang UTC aware."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


async def create_user_session(
    session: AsyncSession,
    user: User,
    *,
    user_agent: str | None = None,
    ttl_days: int = SESSION_TTL_DAYS,
) -> UserSession:
    """Tạo một dòng phiên mới trong `user_sessions` (hỗ trợ đăng nhập song song nhiều thiết bị)."""
    now = now_utc()
    clean_ua = user_agent.strip()[:250] if user_agent else None
    user_session = UserSession(
        user_id=user.id,
        token=generate_session_token(),
        user_agent=clean_ua,
        created_at=now,
        last_used_at=now,
        expires_at=now + timedelta(days=ttl_days),
    )
    user.last_login_at = now
    user.updated_at = now
    session.add(user_session)
    await session.flush()
    await session.refresh(user)
    return user_session


async def resolve_session_and_user(
    session: AsyncSession,
    token: str | None,
) -> tuple[UserSession, User] | None:
    """Tìm cặp (UserSession, User) hợp lệ và chưa hết hạn theo token."""
    if not token or not token.strip():
        return None
    clean_token = token.strip()
    row = (
        await session.execute(
            select(UserSession, User)
            .join(User, UserSession.user_id == User.id)
            .where(UserSession.token == clean_token)
        )
    ).first()
    if row is None:
        return None
    user_session, user = row[0], row[1]
    exp = as_utc(user_session.expires_at)
    if exp is not None and exp <= now_utc():
        await session.delete(user_session)
        await session.flush()
        return None
    return user_session, user


async def delete_user_session_by_token(
    session: AsyncSession,
    token: str | None,
) -> bool:
    """Xoá duy nhất phiên hiện tại khi đăng xuất (không ảnh hưởng thiết bị khác)."""
    if not token or not token.strip():
        return False
    res = await session.execute(
        delete(UserSession).where(UserSession.token == token.strip())
    )
    return bool(getattr(res, "rowcount", 0))


async def revoke_all_user_sessions(session: AsyncSession, user_id: UUID) -> None:
    """Thu hồi toàn bộ phiên của một tài khoản (dùng khi Admin vô hiệu hóa tài khoản)."""
    await session.execute(delete(UserSession).where(UserSession.user_id == user_id))
