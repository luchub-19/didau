import math
import time
from collections import defaultdict


class InMemoryRateLimiter:
    """Sliding-window in-memory rate limiter."""

    def __init__(self, max_requests: int, window_seconds: float) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._history: dict[str, list[float]] = defaultdict(list)

    def is_allowed(self, key: str) -> bool:
        """Kiểm tra xem key có được phép thực hiện thao tác hay không."""
        allowed, _ = self.check(key)
        return allowed

    def check(self, key: str) -> tuple[bool, int]:
        """Kiểm tra rate limit và trả về `(allowed, retry_after_seconds)`."""
        now = time.time()
        cutoff = now - self.window_seconds
        recent = [t for t in self._history[key] if t > cutoff]
        if len(recent) >= self.max_requests:
            self._history[key] = recent
            oldest = min(recent)
            retry_after = max(1, math.ceil((oldest + self.window_seconds) - now))
            return False, retry_after
        recent.append(now)
        self._history[key] = recent
        return True, 0

    def reset(self) -> None:
        """Xóa toàn bộ lịch sử (dùng cho testing)."""
        self._history.clear()


class FocusChatRateLimiter:
    """Authoritative in-memory rate limiter cho T2.1: tối đa 1 tin / 1.500ms / sender_id.

    Hỗ trợ TTL cleanup để Map không tăng vô hạn.
    Lưu ý hạ tầng: in-memory có hiệu lực theo từng Backend process/instance.
    """

    def __init__(self, min_interval_ms: int = 1500, entry_ttl_seconds: float = 300.0) -> None:
        self.min_interval_ms = min_interval_ms
        self.entry_ttl_seconds = entry_ttl_seconds
        self._last_accepted_ms: dict[str, float] = {}
        self._last_cleanup_s: float = time.monotonic()

    def _cleanup(self, now_s: float) -> None:
        if now_s - self._last_cleanup_s < 60.0 and len(self._last_accepted_ms) < 512:
            return
        self._last_cleanup_s = now_s
        cutoff_ms = (now_s - self.entry_ttl_seconds) * 1000.0
        stale = [k for k, ts in self._last_accepted_ms.items() if ts < cutoff_ms]
        for k in stale:
            self._last_accepted_ms.pop(k, None)

    def check_and_record(self, sender_id: str, now_s: float | None = None) -> tuple[bool, int]:
        """Kiểm tra và ghi nhận mốc thời gian nếu được phép.

        Trả về `(allowed, retry_after_ms)`.
        """
        current_s = time.monotonic() if now_s is None else now_s
        self._cleanup(current_s)
        now_ms = current_s * 1000.0
        last_ms = self._last_accepted_ms.get(sender_id)
        if last_ms is not None:
            elapsed_ms = now_ms - last_ms
            if elapsed_ms < self.min_interval_ms:
                retry_after = max(1, math.ceil(self.min_interval_ms - elapsed_ms))
                return False, retry_after
        self._last_accepted_ms[sender_id] = now_ms
        return True, 0

    def reset(self) -> None:
        """Xóa toàn bộ lịch sử (dùng cho testing)."""
        self._last_accepted_ms.clear()
        self._last_cleanup_s = time.monotonic()


# Giới hạn tạo phòng: 5 lần/phút/IP
room_creation_limiter = InMemoryRateLimiter(max_requests=5, window_seconds=60.0)

# Giới hạn gửi chat cũ: 20 tin/10 giây/member
chat_message_limiter = InMemoryRateLimiter(max_requests=20, window_seconds=10.0)

# Focus Discussion (T2.1): cho phép gửi liên tục không cooldown (0ms)
focus_chat_limiter = FocusChatRateLimiter(min_interval_ms=0, entry_ttl_seconds=300.0)

# Giới hạn hiện diện (CR-08): 5 lần/giây/member, vượt thì bỏ im lặng
presence_update_limiter = InMemoryRateLimiter(max_requests=5, window_seconds=1.0)

# Chống spam đề xuất quán ngầm: tối đa 5 quán / phút / thành viên
place_submission_limiter = InMemoryRateLimiter(max_requests=5, window_seconds=60.0)

# Upload ảnh chat: tối đa 20 ảnh / 60 giây / thành viên.
chat_image_upload_limiter = InMemoryRateLimiter(max_requests=20, window_seconds=60.0)
