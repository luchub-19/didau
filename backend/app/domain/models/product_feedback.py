from datetime import datetime
from uuid import UUID

from sqlalchemy import JSON, DateTime, Index, Integer, String, Text, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.id_generator import generate_uuid
from app.core.time_utils import now_utc


class ProductFeedback(Base):
    """Bảng product_feedback: lưu các phiếu đánh giá website Tripper sau khi người dùng Export plan."""

    __tablename__ = "product_feedback"
    __table_args__ = (Index("idx_product_feedback_created", "created_at"),)

    id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=generate_uuid,
    )
    room_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    room_title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    friendliness: Mapped[str] = mapped_column(String(64), nullable=False)
    clarity: Mapped[str] = mapped_column(String(64), nullable=False)
    favorite_features: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    recommend: Mapped[str] = mapped_column(String(64), nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False, default="")
    answers: Mapped[dict[str, object] | None] = mapped_column(JSON, nullable=True)
    lang: Mapped[str] = mapped_column(String(8), nullable=False, default="vi")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        default=now_utc,
    )
