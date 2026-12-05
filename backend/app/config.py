from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_ENV = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    """Cấu hình ứng dụng toàn cục cho Tripper Backend."""

    APP_NAME: str = "Tripper API"
    APP_VERSION: str = "1.0.0"
    APP_ENV: str = "development"
    DEBUG: bool = True

    HOST: str = "0.0.0.0"
    PORT: int = 8000

    TIMEZONE: str = "Asia/Ho_Chi_Minh"

    # PostgreSQL Database URL mặc định
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/tripper"

    # Allowed Origins (danh sách phân tách bằng dấu phẩy)
    ALLOWED_ORIGINS: str = "http://localhost:5173"

    # Seed demo khi khởi động container
    SEED_DEMO: bool = False

    # Nguồn dữ liệu quán: "osm" (mặc định) hoặc "google" (bật lớp Google, có đường lùi về osm)
    PLACES_PROVIDER: str = "osm"

    # Key Google phía server (chỉ bật Places API (New)); rỗng = tắt lớp Google
    GOOGLE_MAPS_SERVER_KEY: str = ""

    # Trần số lần gọi Google Text Search mỗi ngày (miễn phí, chặn để phòng lạm dụng)
    GOOGLE_MATCH_DAILY_LIMIT: int = 1000

    # Trần số phần tử Routes API `computeRouteMatrix` mỗi ngày (T-84); quá trần → ước lượng
    GOOGLE_ROUTES_DAILY_LIMIT: int = 1000

    # Nguồn km/đường đi (gđ7, CR-15): "" (mặc định = như cũ: ước lượng, hoặc Google theo PLACES_PROVIDER) | "valhalla"
    ROUTING_PROVIDER: str = ""

    # Valhalla tự host qua tunnel (docs/VALHALLA.md). URL rỗng = chỉ đọc cache DB, không gọi mạng.
    VALHALLA_URL: str = ""

    # Khoá gửi trong header X-Route-Key (Caddy chặn yêu cầu thiếu khoá); rỗng = không gửi header
    VALHALLA_KEY: str = ""

    # Timeout mỗi yêu cầu Valhalla (giây); quá hạn → ước lượng, không ghi cache
    VALHALLA_TIMEOUT_S: float = 4.0

    # Loại máy chủ phía sau VALHALLA_URL: "self" (Valhalla tự host: /route + /sources_to_targets, header X-Route-Key)
    # | "stadia" (Stadia Maps: /route/v1 + /matrix/v1, header Authorization: Stadia-Auth, tính credit)
    VALHALLA_FLAVOR: str = "self"

    # Chỉ flavor "stadia": trần credit mỗi ngày (giờ VN) trong process; vượt → không gọi, lùi về ước lượng.
    # 6 000 ≈ 200 000 credit/tháng của gói Free chia 31 ngày.
    VALHALLA_DAILY_CREDITS: int = 10000

    # Chỉ flavor "stadia": nghỉ bao lâu (giây) sau HTTP 429 (hết credit/quá tốc độ) trước khi thử lại
    VALHALLA_COOLDOWN_429_S: float = 900.0

    # Thư mục chứa snapshot POI (pois_*.json.gz); rỗng = database/backend/data
    POI_DATA_DIR: str = ""

    # Nominatim User-Agent
    NOMINATIM_USER_AGENT: str = "Tripper/1.0 (student project)"

    # Tài khoản quản trị trang /admin (có thể ghi đè qua biến môi trường)
    ADMIN_USERNAME: str = "admin"
    ADMIN_PASSWORD: str = "password"
    ADMIN_TOKEN_SECRET: str = "tripper-admin-secret-key"

    # Google OAuth 2.0 (bỏ trống = nút Google sẽ báo chưa cấu hình)
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = ""

    @property
    def cors_origins(self) -> list[str]:
        """Danh sách các allowed origins sau khi tách dấu phẩy.

        Bỏ dấu "/" cuối: trình duyệt gửi Origin không có "/", CORSMiddleware so khớp chính xác.
        """
        origins = (o.strip().rstrip("/") for o in self.ALLOWED_ORIGINS.split(","))
        return [o for o in origins if o]

    @property
    def CORS_ORIGINS(self) -> list[str]:
        """Tương thích ngược với các module gọi settings.CORS_ORIGINS."""
        return self.cors_origins

    model_config = SettingsConfigDict(
        env_file=(str(_BACKEND_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    """Trả về cấu hình singleton được cache."""
    return Settings()
