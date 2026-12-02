from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.id_generator import generate_uuid
from app.core.time_utils import now_utc


class RoomHistory(Base):
    """Bảng `room_history`: nhật ký thay đổi kiểu Google Docs/Sheets (xóa quán, đổi thứ tự chặng, đổi lịch)."""

    __tablename__ = "room_history"
    __table_args__ = (
        Index("ix_room_history_room_created", "room_id", "created_at"),
    )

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
    member_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("members.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_nickname: Mapped[str] = mapped_column(String(100), nullable=False)
    actor_avatar_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    action_type: Mapped[str] = mapped_column(String(40), nullable=False)
    summary: Mapped[str] = mapped_column(String(300), nullable=False)
    details: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=now_utc,
        server_default=func.now(),
    )
