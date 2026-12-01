import re
import urllib.parse
from typing import Annotated, Any
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Header, Query, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db
from app.config import get_settings
from app.core.auth import (
    create_oauth_exchange_token,
    create_oauth_state,
    hash_password,
    verify_oauth_exchange_token,
    verify_oauth_state,
    verify_password,
)
from app.core.exceptions import AppException, UnauthorizedError
from app.core.time_utils import now_utc
from app.core.traffic import record_daily_traffic
from app.core.user_sessions import (
    create_user_session,
    delete_user_session_by_token,
    resolve_session_and_user,
)
from app.domain.models.user import User
from app.schemas.auth import (
    AuthProvidersResponse,
    AuthResponse,
    GoogleExchangeRequest,
    LoginRequest,
    RegisterRequest,
    UserResponse,
)

router = APIRouter(prefix="/auth", tags=["Auth"])

RESERVED_USERNAMES = {"admin", "administrator", "root", "system"}
GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo"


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
    resolved = await resolve_session_and_user(session, token)
    if resolved is None:
        raise UnauthorizedError("Phiên đăng nhập không hợp lệ hoặc đã hết hạn.")
    _user_session, user = resolved
    if not user.is_active:
        raise AppException(
            code="ACCOUNT_DISABLED",
            message="Tài khoản này đã bị vô hiệu hóa.",
            status_code=403,
        )
    return user


def _is_allowed_frontend_origin(origin: str) -> bool:
    settings = get_settings()
    clean = origin.strip().rstrip("/")
    if not clean:
        return False
    parsed = urllib.parse.urlsplit(clean)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return False
    if clean in settings.cors_origins:
        return True
    return bool(settings.DEBUG and parsed.hostname in {"localhost", "127.0.0.1"})


def _resolve_frontend_origin(origin_param: str | None, request: Request) -> str:
    settings = get_settings()
    if origin_param and _is_allowed_frontend_origin(origin_param):
        return origin_param.strip().rstrip("/")
    header_origin = request.headers.get("origin")
    if header_origin and _is_allowed_frontend_origin(header_origin):
        return header_origin.strip().rstrip("/")
    return settings.cors_origins[0] if settings.cors_origins else "http://localhost:5173"


def _resolve_google_redirect_uri(request: Request) -> str:
    settings = get_settings()
    if settings.GOOGLE_REDIRECT_URI.strip():
        return settings.GOOGLE_REDIRECT_URI.strip()
    url = str(request.url_for("google_oauth_callback"))
    if request.headers.get("x-forwarded-proto") == "https" and url.startswith("http://"):
        url = "https://" + url[len("http://") :]
    return url


async def _exchange_google_code(
    code: str,
    redirect_uri: str,
    *,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    if client is None:
        async with httpx.AsyncClient(timeout=10.0) as local_client:
            return await _exchange_google_code(code, redirect_uri, client=local_client)

    try:
        token_res = await client.post(
            GOOGLE_TOKEN_ENDPOINT,
            data={
                "code": code,
                "client_id": settings.GOOGLE_CLIENT_ID.strip(),
                "client_secret": settings.GOOGLE_CLIENT_SECRET.strip(),
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
        )
    except httpx.HTTPError as exc:
        raise AppException(
            code="GOOGLE_AUTH_FAILED",
            message="Không kết nối được tới máy chủ Google.",
            status_code=502,
        ) from exc

    if token_res.status_code != 200:
        raise AppException(
            code="GOOGLE_AUTH_FAILED",
            message="Không thể xác thực mã đăng nhập từ Google.",
            status_code=401,
        )
    token_data = token_res.json()
    access_token = token_data.get("access_token")
    if not access_token:
        raise AppException(
            code="GOOGLE_AUTH_FAILED",
            message="Thiếu access token từ Google.",
            status_code=401,
        )

    try:
        info_res = await client.get(
            GOOGLE_USERINFO_ENDPOINT,
            headers={"Authorization": f"Bearer {access_token}"},
        )
    except httpx.HTTPError as exc:
        raise AppException(
            code="GOOGLE_AUTH_FAILED",
            message="Không lấy được thông tin tài khoản Google.",
            status_code=502,
        ) from exc

    if info_res.status_code != 200:
        raise AppException(
            code="GOOGLE_AUTH_FAILED",
            message="Không lấy được thông tin tài khoản Google.",
            status_code=401,
        )
    return dict(info_res.json())


async def _derive_unique_username(session: AsyncSession, raw_hint: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_.-]+", "_", raw_hint.strip()).strip("_.-").lower()[:24]
    if len(slug) < 2 or slug in RESERVED_USERNAMES:
        slug = "tripper"
    candidate = slug
    suffix = 2
    while True:
        exists = await session.scalar(
            select(User.id).where(func.lower(User.username) == candidate.lower())
        )
        if exists is None:
            return candidate
        tail = f"_{suffix}"
        candidate = f"{slug[: 30 - len(tail)]}{tail}"
        suffix += 1


async def _find_or_create_google_user(session: AsyncSession, profile: dict[str, Any]) -> User:
    sub = str(profile.get("sub") or "").strip()
    if not sub:
        raise AppException(
            code="GOOGLE_AUTH_FAILED",
            message="Thiếu định danh Google (sub).",
            status_code=401,
        )
    email = str(profile.get("email") or "").strip() or None
    display_name = str(profile.get("name") or "").strip()[:60] or None
    avatar_url = str(profile.get("picture") or "").strip()[:500] or None

    user = await session.scalar(select(User).where(User.google_sub == sub))
    if user is not None:
        if email and user.email != email:
            user.email = email
        if display_name and not user.display_name:
            user.display_name = display_name
        if avatar_url and user.avatar_url != avatar_url:
            user.avatar_url = avatar_url
        user.updated_at = now_utc()
        await session.flush()
        return user

    raw_hint = (email.split("@")[0] if email else "") or (display_name or "tripper")
    username = await _derive_unique_username(session, raw_hint)
    now = now_utc()
    user = User(
        username=username,
        display_name=display_name or username,
        email=email,
        google_sub=sub,
        avatar_url=avatar_url,
        auth_provider="google",
        password_hash=None,
        role="USER",
        is_active=True,
        created_at=now,
        updated_at=now,
        last_login_at=now,
    )
    session.add(user)
    await session.flush()
    await session.refresh(user)
    return user


@router.get(
    "/providers",
    response_model=AuthProvidersResponse,
    status_code=status.HTTP_200_OK,
    summary="Kiểm tra các phương thức đăng nhập nhanh đang bật",
)
async def get_auth_providers() -> AuthProvidersResponse:
    settings = get_settings()
    google_ready = bool(settings.GOOGLE_CLIENT_ID.strip() and settings.GOOGLE_CLIENT_SECRET.strip())
    return AuthProvidersResponse(google_enabled=google_ready)


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Đăng ký tài khoản người dùng mới",
)
async def register_user(
    request: Request,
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
    now = now_utc()
    user = User(
        username=username,
        display_name=display_name or None,
        password_hash=hash_password(payload.password),
        auth_provider="local",
        role="USER",
        is_active=True,
        created_at=now,
        updated_at=now,
        last_login_at=now,
    )
    session.add(user)
    await session.flush()
    user_session = await create_user_session(
        session, user, user_agent=request.headers.get("user-agent")
    )
    return AuthResponse(user=UserResponse.model_validate(user), token=user_session.token)


@router.post(
    "/login",
    response_model=AuthResponse,
    status_code=status.HTTP_200_OK,
    summary="Đăng nhập bằng tài khoản và mật khẩu (hỗ trợ đa thiết bị)",
)
async def login_user(
    request: Request,
    payload: LoginRequest,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AuthResponse:
    username = payload.username.strip()
    user = await session.scalar(
        select(User).where(func.lower(User.username) == username.lower())
    )
    if user is None:
        raise AppException(
            code="INVALID_CREDENTIALS",
            message="Sai tên đăng nhập hoặc mật khẩu.",
            status_code=401,
        )
    if not user.password_hash:
        raise AppException(
            code="GOOGLE_ACCOUNT_ONLY",
            message="Tài khoản này đăng nhập bằng Google. Hãy chọn nút Tiếp tục với Google.",
            status_code=401,
        )
    if not verify_password(payload.password, user.password_hash):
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

    user_session = await create_user_session(
        session, user, user_agent=request.headers.get("user-agent")
    )
    return AuthResponse(user=UserResponse.model_validate(user), token=user_session.token)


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
    summary="Đăng xuất phiên trên thiết bị hiện tại",
)
async def logout_user(
    token: Annotated[str | None, Depends(_extract_user_token)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> dict[str, str]:
    await delete_user_session_by_token(session, token)
    return {"status": "ok"}


@router.get(
    "/google/login",
    summary="Bắt đầu luồng Google OAuth 2.0",
)
async def google_oauth_login(
    request: Request,
    origin: str | None = Query(default=None),
) -> RedirectResponse:
    settings = get_settings()
    if not settings.GOOGLE_CLIENT_ID.strip() or not settings.GOOGLE_CLIENT_SECRET.strip():
        raise AppException(
            code="GOOGLE_OAUTH_NOT_CONFIGURED",
            message="Google OAuth chưa được cấu hình trên máy chủ (thiếu GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET).",
            status_code=501,
        )

    frontend_origin = _resolve_frontend_origin(origin, request)
    redirect_uri = _resolve_google_redirect_uri(request)
    state = create_oauth_state(frontend_origin, redirect_uri)
    params = urllib.parse.urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID.strip(),
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "access_type": "online",
            "prompt": "select_account",
            "state": state,
        }
    )
    return RedirectResponse(url=f"{GOOGLE_AUTH_ENDPOINT}?{params}", status_code=302)


@router.get(
    "/google/callback",
    name="google_oauth_callback",
    summary="Callback từ Google OAuth 2.0",
)
async def google_oauth_callback(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_db)],
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
) -> RedirectResponse:
    verified = verify_oauth_state(state)
    settings = get_settings()
    fallback_origin = settings.cors_origins[0] if settings.cors_origins else "http://localhost:5173"
    if verified is None:
        qs = urllib.parse.urlencode({"oauth_error": "invalid_state"})
        return RedirectResponse(url=f"{fallback_origin}/?{qs}", status_code=302)

    frontend_origin, redirect_uri = verified
    if error or not code:
        qs = urllib.parse.urlencode({"oauth_error": error or "cancelled"})
        return RedirectResponse(url=f"{frontend_origin}/?{qs}", status_code=302)

    try:
        profile = await _exchange_google_code(code, redirect_uri)
        user = await _find_or_create_google_user(session, profile)
        if not user.is_active:
            qs = urllib.parse.urlencode({"oauth_error": "disabled"})
            return RedirectResponse(url=f"{frontend_origin}/?{qs}", status_code=302)

        exchange_code = create_oauth_exchange_token(str(user.id))
        qs = urllib.parse.urlencode({"oauth_code": exchange_code})
        return RedirectResponse(url=f"{frontend_origin}/?{qs}", status_code=302)
    except AppException as exc:
        err_key = "disabled" if exc.code == "ACCOUNT_DISABLED" else "failed"
        qs = urllib.parse.urlencode({"oauth_error": err_key})
        return RedirectResponse(url=f"{frontend_origin}/?{qs}", status_code=302)


@router.post(
    "/google/exchange",
    response_model=AuthResponse,
    status_code=status.HTTP_200_OK,
    summary="Đổi mã một lần sau Google OAuth để nhận user_session token",
)
async def exchange_google_oauth_code(
    request: Request,
    payload: GoogleExchangeRequest,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AuthResponse:
    raw_uid = verify_oauth_exchange_token(payload.code, consume=True)
    if not raw_uid:
        raise AppException(
            code="OAUTH_CODE_INVALID",
            message="Mã đăng nhập Google đã hết hạn hoặc đã được sử dụng.",
            status_code=400,
        )

    try:
        user_uuid = UUID(raw_uid)
    except ValueError as exc:
        raise UnauthorizedError("Mã đăng nhập Google không hợp lệ.") from exc

    user = await session.get(User, user_uuid)
    if user is None:
        raise UnauthorizedError("Không tìm thấy tài khoản Google.")
    if not user.is_active:
        raise AppException(
            code="ACCOUNT_DISABLED",
            message="Tài khoản này đã bị vô hiệu hóa.",
            status_code=403,
        )

    user_session = await create_user_session(
        session, user, user_agent=request.headers.get("user-agent")
    )
    return AuthResponse(user=UserResponse.model_validate(user), token=user_session.token)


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
