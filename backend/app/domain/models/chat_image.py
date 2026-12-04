from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, Integer, LargeBinary, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.id_generator import generate_uuid
from app.core.time_utils import now_utc


class ChatImage(Base):
    """Bảng chat_images: ảnh gửi trong thảo luận quán, lưu nguyên byte (đã được trình duyệt thu nhỏ).

    Tin nhắn chỉ mang `id` của ảnh; ảnh được phục vụ qua GET /api/v1/images/{id}. `id` là UUID ngẫu nhiên
    nên link không đoán được (ai có link thì xem được, giống Messenger/Discord). Xoá phòng thì xoá ảnh.
    """

    __tablename__ = "chat_images"
    __table_args__ = (Index("idx_chat_images_room", "room_id"),)

    id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=generate_uuid,
    )
    room_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("rooms.id", ondelete="CASCADE"),
        nullable=False,
    )
    uploader_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("members.id", ondelete="SET NULL"),
        nullable=True,
    )
    mime: Mapped[str] = mapped_column(String(32), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        default=now_utc,
    )
