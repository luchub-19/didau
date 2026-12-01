import base64
import hashlib
import hmac
import json
import secrets
import time

from app.config import get_settings

PBKDF2_ITERATIONS = 100_000
ADMIN_TOKEN_TTL_S = 24 * 60 * 60
OAUTH_STATE_TTL_S = 10 * 60
OAUTH_EXCHANGE_TTL_S = 180

_consumed_oauth_nonces: dict[str, int] = {}


def hash_password(password: str) -> str:
    """Băm mật khẩu bằng PBKDF2-HMAC-SHA256 kèm salt ngẫu nhiên 16 byte."""
    salt = secrets.token_hex(16)
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        PBKDF2_ITERATIONS,
    ).hex()
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${derived}"


def verify_password(password: str, stored_hash: str) -> bool:
    """So khớp mật khẩu dạng constant-time với chuỗi hash đã lưu."""
    try:
        algo, iters_str, salt, expected = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        iters = int(iters_str)
    except ValueError:
        return False

    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        iters,
    ).hex()
    return hmac.compare_digest(derived, expected)


def generate_session_token() -> str:
    """Sinh token phiên ngẫu nhiên an toàn cho tài khoản người dùng."""
    return secrets.token_urlsafe(32)


def _sign_payload(payload: str) -> str:
    secret = get_settings().ADMIN_TOKEN_SECRET.encode("utf-8")
    return hmac.new(secret, payload.encode("utf-8"), hashlib.sha256).hexdigest()


def create_admin_token(username: str, ttl_seconds: int = ADMIN_TOKEN_TTL_S) -> str:
    """Tạo token admin có chữ ký HMAC-SHA256 và thời hạn (mặc định 24 giờ)."""
    expires_at = int(time.time()) + ttl_seconds
    nonce = secrets.token_hex(8)
    payload = f"admin.{username}.{expires_at}.{nonce}"
    sig = _sign_payload(payload)
    return f"{payload}.{sig}"


def verify_admin_token(token: str | None) -> str | None:
    """Kiểm tra token admin; trả về username nếu hợp lệ và chưa hết hạn, ngược lại None."""
    if not token:
        return None
    parts = token.split(".")
    if len(parts) != 5 or parts[0] != "admin":
        return None
    prefix, username, exp_str, nonce, provided_sig = parts
    payload = f"{prefix}.{username}.{exp_str}.{nonce}"
    expected_sig = _sign_payload(payload)
    if not hmac.compare_digest(provided_sig, expected_sig):
        return None
    try:
        expires_at = int(exp_str)
    except ValueError:
        return None
    if int(time.time()) > expires_at:
        return None
    return username


def create_oauth_state(
    frontend_origin: str,
    redirect_uri: str,
    ttl_seconds: int = OAUTH_STATE_TTL_S,
) -> str:
    """Tạo state OAuth ký HMAC-SHA256 chống CSRF và lưu origin + redirect_uri."""
    raw = json.dumps(
        {
            "o": frontend_origin,
            "r": redirect_uri,
            "exp": int(time.time()) + ttl_seconds,
            "n": secrets.token_hex(8),
        },
        separators=(",", ":"),
    ).encode("utf-8")
    encoded = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    payload = f"oauth.{encoded}"
    return f"{payload}.{_sign_payload(payload)}"


def verify_oauth_state(state: str | None) -> tuple[str, str] | None:
    """Xác thực OAuth state và trả về (frontend_origin, redirect_uri) hoặc None."""
    if not state:
        return None
    parts = state.split(".")
    if len(parts) != 3 or parts[0] != "oauth":
        return None
    prefix, encoded, provided_sig = parts
    payload = f"{prefix}.{encoded}"
    if not hmac.compare_digest(provided_sig, _sign_payload(payload)):
        return None
    try:
        padding = "=" * (-len(encoded) % 4)
        data = json.loads(base64.urlsafe_b64decode(encoded + padding).decode("utf-8"))
        expires_at = int(data["exp"])
        frontend_origin = str(data["o"])
        redirect_uri = str(data["r"])
    except (ValueError, KeyError, TypeError):
        return None
    if int(time.time()) > expires_at:
        return None
    return frontend_origin, redirect_uri


def create_oauth_exchange_token(
    user_id: str,
    ttl_seconds: int = OAUTH_EXCHANGE_TTL_S,
) -> str:
    """Tạo mã trao đổi 1 lần sau Google OAuth callback (hết hạn ngắn, không đưa token chính lên URL)."""
    raw = json.dumps(
        {
            "u": user_id,
            "exp": int(time.time()) + ttl_seconds,
            "n": secrets.token_hex(12),
        },
        separators=(",", ":"),
    ).encode("utf-8")
    encoded = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    payload = f"oauthx.{encoded}"
    return f"{payload}.{_sign_payload(payload)}"


def verify_oauth_exchange_token(token: str | None, *, consume: bool = True) -> str | None:
    """Xác thực và thu hồi mã trao đổi OAuth một lần; trả về user_id hoặc None."""
    if not token:
        return None
    parts = token.strip().split(".")
    if len(parts) != 3 or parts[0] != "oauthx":
        return None
    prefix, encoded, provided_sig = parts
    payload = f"{prefix}.{encoded}"
    if not hmac.compare_digest(provided_sig, _sign_payload(payload)):
        return None
    try:
        padding = "=" * (-len(encoded) % 4)
        data = json.loads(base64.urlsafe_b64decode(encoded + padding).decode("utf-8"))
        expires_at = int(data["exp"])
        nonce = str(data["n"])
        user_id = str(data["u"])
    except (ValueError, KeyError, TypeError):
        return None

    now = int(time.time())
    if now > expires_at:
        return None

    # Dọn các nonce đã hết hạn để tránh tăng RAM
    expired_keys = [k for k, exp in _consumed_oauth_nonces.items() if exp < now]
    for k in expired_keys:
        _consumed_oauth_nonces.pop(k, None)

    if nonce in _consumed_oauth_nonces:
        return None
    if consume:
        _consumed_oauth_nonces[nonce] = expires_at
    return user_id
