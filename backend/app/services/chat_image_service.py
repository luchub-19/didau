from uuid import UUID

from app.core.exceptions import AppException, RateLimitExceededError, ValidationError
from app.core.rate_limiter import chat_image_upload_limiter
from app.domain.models.chat_image import ChatImage
from app.domain.models.member import Member
from app.repositories.chat_image_repo import IChatImageRepository

# Trình duyệt đã thu ảnh về cạnh dài 1600px (~300 KB); 1,5 MB là trần an toàn cho ảnh PNG/ảnh nhiều chi tiết.
MAX_CHAT_IMAGE_BYTES = 1_500_000
# Neon free 0,5 GB: 100 ảnh × ~300 KB ≈ 30 MB mỗi phòng.
MAX_CHAT_IMAGES_PER_ROOM = 100


class ChatImageTooLargeError(AppException):
    def __init__(self) -> None:
        super().__init__(
            code="IMAGE_TOO_LARGE",
            message="Ảnh vượt quá dung lượng cho phép.",
            status_code=413,
            details={"maxBytes": MAX_CHAT_IMAGE_BYTES},
        )


class ChatImageLimitReachedError(AppException):
    def __init__(self, used: int) -> None:
        super().__init__(
            code="IMAGE_LIMIT_REACHED",
            message=f"Phòng đã đủ {MAX_CHAT_IMAGES_PER_ROOM} ảnh.",
            status_code=409,
            details={"limit": MAX_CHAT_IMAGES_PER_ROOM, "used": used},
        )


class ChatImageNotFoundError(AppException):
    def __init__(self) -> None:
        super().__init__(code="IMAGE_NOT_FOUND", message="Không tìm thấy ảnh.", status_code=404)


def sniff_image_mime(data: bytes) -> str | None:
    """Nhận dạng định dạng ảnh theo byte đầu file (không tin Content-Type do client gửi)."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


class ChatImageService:
    """Nghiệp vụ ảnh chat: kiểm tra định dạng/dung lượng/trần phòng rồi lưu."""

    def __init__(self, repo: IChatImageRepository) -> None:
        self.repo = repo

    async def upload(self, room_id: UUID, member: Member, data: bytes) -> ChatImage:
        allowed, retry_after = chat_image_upload_limiter.check(str(member.id))
        if not allowed:
            raise RateLimitExceededError(details={"retryAfterSeconds": retry_after})
        if not data:
            raise ValidationError("Không có dữ liệu ảnh.")
        if len(data) > MAX_CHAT_IMAGE_BYTES:
            raise ChatImageTooLargeError()
        mime = sniff_image_mime(data)
        if mime is None:
            raise ValidationError(
                "Chỉ nhận ảnh JPEG, PNG hoặc WebP.", details={"field": "body"}
            )
        used = await self.repo.count_by_room(room_id)
        if used >= MAX_CHAT_IMAGES_PER_ROOM:
            raise ChatImageLimitReachedError(used)
        return await self.repo.create(room_id, member.id, mime, data)

    async def get(self, image_id: UUID) -> ChatImage:
        image = await self.repo.get(image_id)
        if image is None:
            raise ChatImageNotFoundError()
        return image
