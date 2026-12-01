from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from app.domain.enums import ChatTag

MAX_MESSAGE_LENGTH = 4000
MAX_NOTE_LENGTH = 400
MAX_SENDER_NAME_LENGTH = 30
MAX_MESSAGES_PER_VENUE = 50
DEFAULT_HISTORY_LIMIT = 150
MAX_HISTORY_LIMIT = 150

VALID_CHAT_TAGS: frozenset[str] = frozenset(tag.value for tag in ChatTag)


def normalize_plain_text(raw: str) -> str:
    """Chuẩn hóa plain text: chuyển CRLF -> LF, loại bỏ ký tự điều khiển không cần thiết và trim."""
    normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
    cleaned = "".join(
        ch for ch in normalized if (ord(ch) >= 32 and ord(ch) != 127) or ch in ("\n", "\t")
    )
    return cleaned.strip()


def format_utc_iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    iso = dt.isoformat()
    if iso.endswith("+00:00"):
        return iso[:-6] + "Z"
    return iso


class ChatMessageResponse(BaseModel):
    id: str
    roomId: str
    targetId: str
    senderId: str
    senderName: str
    tag: str | None = None
    content: str
    createdAt: str
    clientMessageId: str | None = None


class VenueNoteResponse(BaseModel):
    roomId: str | None = None
    venueId: str
    content: str
    updatedBy: str | None = None
    updatedAt: str | None = None


class RoomMessagesResponse(BaseModel):
    roomId: str
    messages: list[ChatMessageResponse]
    notesByVenue: dict[str, VenueNoteResponse]


class UpdateVenueNoteRequest(BaseModel):
    content: Any = Field(..., description="Nội dung ghi chú chung của quán (plain text, <= 400 ký tự)")


class DiscussionError(Exception):
    """Lỗi nghiệp vụ có mã chuẩn T2.1 dùng chung cho cả REST và WebSocket."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
        retry_after_ms: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retry_after_ms = retry_after_ms


def validate_message_content(raw: Any) -> str:
    if not isinstance(raw, str):
        raise DiscussionError("CONTENT_EMPTY", "Nội dung tin nhắn phải là chuỗi văn bản.", 400)
    cleaned = normalize_plain_text(raw)
    if not cleaned:
        raise DiscussionError("CONTENT_EMPTY", "Nội dung tin nhắn không được để trống.", 400)
    if len(cleaned) > MAX_MESSAGE_LENGTH:
        raise DiscussionError(
            "CONTENT_TOO_LONG",
            f"Tin nhắn không được vượt quá {MAX_MESSAGE_LENGTH} ký tự.",
            400,
        )
    return cleaned


def validate_note_content(raw: Any) -> str:
    if not isinstance(raw, str):
        raise DiscussionError("CONTENT_TOO_LONG", "Ghi chú phải là chuỗi văn bản.", 400)
    cleaned = normalize_plain_text(raw)
    if len(cleaned) > MAX_NOTE_LENGTH:
        raise DiscussionError(
            "CONTENT_TOO_LONG",
            f"Ghi chú không được vượt quá {MAX_NOTE_LENGTH} ký tự.",
            400,
        )
    return cleaned


def validate_chat_tag(raw: Any) -> str | None:
    if raw is None or raw == "":
        return None
    if not isinstance(raw, str) or raw not in VALID_CHAT_TAGS:
        raise DiscussionError("INVALID_TAG", "Tag thảo luận không hợp lệ.", 400)
    return raw


def parse_uuid_field(raw: Any, field_name: str, error_code: str = "VENUE_NOT_IN_ROOM") -> UUID:
    if isinstance(raw, UUID):
        return raw
    if not isinstance(raw, str) or not raw.strip():
        raise DiscussionError(error_code, f"Trường {field_name} không hợp lệ.", 404)
    try:
        return UUID(raw.strip())
    except ValueError as exc:
        raise DiscussionError(error_code, f"Trường {field_name} không hợp lệ.", 404) from exc
