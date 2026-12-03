from datetime import date, datetime
from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.id_generator import generate_room_code, generate_uuid
from app.core.time_utils import now_utc
from app.domain.enums import CityCode, RoomStatus, TieBreakStrategyName

if TYPE_CHECKING:
    from app.domain.models.conflict import Conflict
    from app.domain.models.decision import DecisionSession
    from app.domain.models.member import Member
    from app.domain.models.place import Place
    from app.domain.models.schedule import ScheduleItem


class Room(Base):
    """Bảng rooms: Phòng lập kế hoạch đi chơi theo CONTRACTS.md."""

    __tablename__ = "rooms"
    __table_args__ = (
        CheckConstraint(
            "start_minute >= 0 AND start_minute <= 1439",
            name="chk_rooms_start_minute",
        ),
        CheckConstraint(
            "end_minute >= 0 AND end_minute <= 1439",
            name="chk_rooms_end_minute",
        ),
        CheckConstraint(
            "max_places_per_member IS NULL OR "
            "(max_places_per_member >= 1 AND max_places_per_member <= 10)",
            name="chk_rooms_max_places_per_member",
        ),
        Index("idx_rooms_code", "code"),
        Index("idx_rooms_status", "status"),
    )

    id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=generate_uuid,
    )
    code: Mapped[str] = mapped_column(
        String(10),
        unique=True,
        nullable=False,
        default=generate_room_code,
    )
    title: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )
    description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )
    event_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )
    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default=RoomStatus.PLANNING.value,
        server_default=RoomStatus.PLANNING.value,
    )
    tie_break_strategy: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default=TieBreakStrategyName.EARLIEST_SUBMISSION.value,
        server_default=TieBreakStrategyName.EARLIEST_SUBMISSION.value,
    )
    budget_limit: Mapped[int | None] = mapped_column(
        BigInteger,
        nullable=True,
    )
    city: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        default=CityCode.HCM.value,
        server_default=CityCode.HCM.value,
    )
    origin_lat: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
    )
    origin_lng: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
    )
    start_minute: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1020,
        server_default="1020",
    )
    end_minute: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1380,
        server_default="1380",
    )
    activities: Mapped[list[dict[str, Any]] | None] = mapped_column(
        JSON,
        nullable=True,
        default=None,
    )
    state_version: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=0,
        server_default="0",
    )
    max_places_per_member: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        default=now_utc,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
        default=now_utc,
    )

    # Relationships
    members: Mapped[list["Member"]] = relationship(
        "Member",
        back_populates="room",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    places: Mapped[list["Place"]] = relationship(
        "Place",
        back_populates="room",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    schedule_items: Mapped[list["ScheduleItem"]] = relationship(
        "ScheduleItem",
        back_populates="room",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    conflicts: Mapped[list["Conflict"]] = relationship(
        "Conflict",
        back_populates="room",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    decision_sessions: Mapped[list["DecisionSession"]] = relationship(
        "DecisionSession",
        back_populates="room",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
