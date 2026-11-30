import hashlib
import hmac
import secrets
import time

from app.config import get_settings

PBKDF2_ITERATIONS = 100_000
ADMIN_TOKEN_TTL_S = 24 * 60 * 60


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


def _sign_admin_payload(payload: str) -> str:
    secret = get_settings().ADMIN_TOKEN_SECRET.encode("utf-8")
    return hmac.new(secret, payload.encode("utf-8"), hashlib.sha256).hexdigest()


def create_admin_token(username: str, ttl_seconds: int = ADMIN_TOKEN_TTL_S) -> str:
    """Tạo token admin có chữ ký HMAC-SHA256 và thời hạn (mặc định 24 giờ)."""
    expires_at = int(time.time()) + ttl_seconds
    nonce = secrets.token_hex(8)
    payload = f"admin.{username}.{expires_at}.{nonce}"
    sig = _sign_admin_payload(payload)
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
    expected_sig = _sign_admin_payload(payload)
    if not hmac.compare_digest(provided_sig, expected_sig):
        return None
    try:
        expires_at = int(exp_str)
    except ValueError:
        return None
    if int(time.time()) > expires_at:
        return None
    return username
