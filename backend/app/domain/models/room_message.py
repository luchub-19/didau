from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.id_generator import generate_uuid
from app.core.time_utils import now_utc


class RoomMessage(Base):
    """Bảng room_messages: Tin nhắn thảo luận riêng cho từng quán trong phòng (T2.1)."""

    __tablename__ = "room_messages"
    __table_args__ = (
        Index("idx_room_messages_room_target_created", "room_id", "target_id", "created_at"),
        Index("idx_room_messages_room_created", "room_id", "created_at"),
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
    target_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("places.id", ondelete="CASCADE"),
        nullable=False,
    )
    sender_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("members.id", ondelete="CASCADE"),
        nullable=False,
    )
    sender_name: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )
    tag: Mapped[str | None] = mapped_column(
        String(32),
        nullable=True,
    )
    content: Mapped[str] = mapped_column(
        String(4000),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        default=now_utc,
    )


class VenueNote(Base):
    """Bảng venue_notes: Ghi chú chung được ghim (tối đa 400 ký tự) cho từng quán trong phòng (T2.1)."""

    __tablename__ = "venue_notes"
    __table_args__ = (
        UniqueConstraint("room_id", "venue_id", name="uq_venue_notes_room_venue"),
        Index("idx_venue_notes_room_venue", "room_id", "venue_id"),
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
    venue_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("places.id", ondelete="CASCADE"),
        nullable=False,
    )
    content: Mapped[str] = mapped_column(
        String(400),
        nullable=False,
        default="",
        server_default="",
    )
    updated_by: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("members.id", ondelete="SET NULL"),
        nullable=True,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
        default=now_utc,
    )
