from typing import Annotated

from fastapi import APIRouter, Depends, Header, status
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db
from app.core.auth import generate_session_token, hash_password, verify_password
from app.core.exceptions import AppException, UnauthorizedError
from app.core.time_utils import now_utc
from app.core.traffic import record_daily_traffic
from app.domain.models.user import User
from app.schemas.auth import AuthResponse, LoginRequest, RegisterRequest, UserResponse

router = APIRouter(prefix="/auth", tags=["Auth"])

RESERVED_USERNAMES = {"admin", "administrator", "root", "system"}


def _extract_user_token(
    x_user_token: str | None = Header(default=None, alias="X-User-Token"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> str | None:
    if x_user_token:
        return x_user_token.strip()
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


async def get_authenticated_user(
    token: Annotated[str | None, Depends(_extract_user_token)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> User:
    if not token:
        raise UnauthorizedError("Thiếu token đăng nhập tài khoản.")
    user = await session.scalar(select(User).where(User.session_token == token))
    if user is None:
        raise UnauthorizedError("Phiên đăng nhập không hợp lệ hoặc đã hết hạn.")
    if not user.is_active:
        raise AppException(
            code="ACCOUNT_DISABLED",
            message="Tài khoản này đã bị vô hiệu hóa.",
            status_code=403,
        )
    return user


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Đăng ký tài khoản người dùng mới",
)
async def register_user(
    payload: RegisterRequest,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AuthResponse:
    username = payload.username.strip()
    if len(username) < 2:
        raise AppException(
            code="VALIDATION_ERROR",
            message="Tên đăng nhập cần tối thiểu 2 ký tự.",
            status_code=422,
        )
    if username.lower() in RESERVED_USERNAMES:
        raise AppException(
            code="USERNAME_RESERVED",
            message="Tên đăng nhập này được hệ thống bảo lưu.",
            status_code=400,
        )

    existing = await session.scalar(
        select(User).where(func.lower(User.username) == username.lower())
    )
    if existing is not None:
        raise AppException(
            code="USERNAME_TAKEN",
            message="Tên đăng nhập này đã được sử dụng.",
            status_code=409,
        )

    display_name = payload.display_name.strip() if payload.display_name else None
    token = generate_session_token()
    now = now_utc()
    user = User(
        username=username,
        display_name=display_name or None,
        password_hash=hash_password(payload.password),
        role="USER",
        is_active=True,
        session_token=token,
        created_at=now,
        updated_at=now,
        last_login_at=now,
    )
    session.add(user)
    await session.flush()
    await session.refresh(user)
    return AuthResponse(user=UserResponse.model_validate(user), token=token)


@router.post(
    "/login",
    response_model=AuthResponse,
    status_code=status.HTTP_200_OK,
    summary="Đăng nhập bằng tài khoản và mật khẩu",
)
async def login_user(
    payload: LoginRequest,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AuthResponse:
    username = payload.username.strip()
    user = await session.scalar(
        select(User).where(func.lower(User.username) == username.lower())
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppException(
            code="INVALID_CREDENTIALS",
            message="Sai tên đăng nhập hoặc mật khẩu.",
            status_code=401,
        )
    if not user.is_active:
        raise AppException(
            code="ACCOUNT_DISABLED",
            message="Tài khoản này đã bị vô hiệu hóa.",
            status_code=403,
        )

    token = generate_session_token()
    now = now_utc()
    user.session_token = token
    user.last_login_at = now
    user.updated_at = now
    await session.flush()
    await session.refresh(user)
    return AuthResponse(user=UserResponse.model_validate(user), token=token)


@router.get(
    "/me",
    response_model=UserResponse,
    status_code=status.HTTP_200_OK,
    summary="Lấy thông tin tài khoản đang đăng nhập",
)
async def get_me(
    current_user: Annotated[User, Depends(get_authenticated_user)],
) -> UserResponse:
    return UserResponse.model_validate(current_user)


@router.post(
    "/logout",
    status_code=status.HTTP_200_OK,
    summary="Đăng xuất tài khoản hiện tại",
)
async def logout_user(
    token: Annotated[str | None, Depends(_extract_user_token)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> dict[str, str]:
    if token:
        user = await session.scalar(select(User).where(User.session_token == token))
        if user is not None:
            user.session_token = None
            user.updated_at = now_utc()
            await session.flush()
    return {"status": "ok"}


@router.post(
    "/visit",
    status_code=status.HTTP_200_OK,
    summary="Ghi nhận 1 lượt truy cập trang (phục vụ thống kê Admin)",
)
async def track_visit(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> dict[str, str]:
    try:
        await record_daily_traffic(session, page_views=1)
    except SQLAlchemyError:
        pass
    return {"status": "ok"}
