from datetime import date

from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.time_utils import now_utc, now_vietnam
from app.domain.models.traffic import TrafficDaily

# Bộ đếm nhẹ trong RAM cho request API từ lúc khởi động (luôn phản ánh ngay kể cả khi chưa flush)
_session_api_requests: int = 0
_session_api_by_day: dict[date, int] = {}


def get_in_memory_api_counts() -> tuple[int, dict[date, int]]:
    """Trả về (tổng request API từ lúc khởi động, map theo ngày giờ VN)."""
    return _session_api_requests, dict(_session_api_by_day)


def reset_in_memory_api_counts() -> None:
    """Reset bộ đếm RAM (dùng cho test)."""
    global _session_api_requests
    _session_api_requests = 0
    _session_api_by_day.clear()


async def record_daily_traffic(
    session: AsyncSession,
    *,
    page_views: int = 0,
    api_requests: int = 0,
    rooms_created: int = 0,
) -> None:
    """Cộng dồn số liệu truy cập ngày hôm nay (giờ VN) vào bảng `traffic_daily`."""
    today = now_vietnam().date()
    row = await session.get(TrafficDaily, today)
    if row is None:
        row = TrafficDaily(
            day=today,
            page_views=page_views,
            api_requests=api_requests,
            rooms_created=rooms_created,
            updated_at=now_utc(),
        )
        session.add(row)
    else:
        row.page_views += page_views
        row.api_requests += api_requests
        row.rooms_created += rooms_created
        row.updated_at = now_utc()
    await session.flush()


class TrafficCounterMiddleware:
    """Middleware ASGI siêu nhẹ đếm lượt gọi API công khai (bỏ qua /health và /admin)."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        global _session_api_requests
        if scope["type"] == "http":
            path: str = scope.get("path", "")
            if (
                path.startswith("/api/v1/")
                and not path.startswith("/api/v1/admin")
                and path != "/api/v1/auth/visit"
            ):
                today = now_vietnam().date()
                _session_api_requests += 1
                _session_api_by_day[today] = _session_api_by_day.get(today, 0) + 1
        await self.app(scope, receive, send)
