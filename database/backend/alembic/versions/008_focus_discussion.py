"""008_focus_discussion: bảng `room_messages` và `venue_notes` cho Focus Discussion theo từng quán (T2.1)

Revision ID: 008
Revises: 007
Create Date: 2026-11-30 15:50:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "008"
down_revision: str | None = "007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "room_messages",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "room_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("rooms.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "target_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("places.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "sender_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("members.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("sender_name", sa.String(length=30), nullable=False),
        sa.Column("tag", sa.String(length=32), nullable=True),
        sa.Column("content", sa.String(length=200), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index(
        "idx_room_messages_room_target_created",
        "room_messages",
        ["room_id", "target_id", "created_at"],
    )
    op.create_index(
        "idx_room_messages_room_created",
        "room_messages",
        ["room_id", "created_at"],
    )

    op.create_table(
        "venue_notes",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "room_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("rooms.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "venue_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("places.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("content", sa.String(length=400), nullable=False, server_default=""),
        sa.Column(
            "updated_by",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("members.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("room_id", "venue_id", name="uq_venue_notes_room_venue"),
    )
    op.create_index(
        "idx_venue_notes_room_venue",
        "venue_notes",
        ["room_id", "venue_id"],
    )


def downgrade() -> None:
    op.drop_index("idx_venue_notes_room_venue", table_name="venue_notes")
    op.drop_table("venue_notes")
    op.drop_index("idx_room_messages_room_created", table_name="room_messages")
    op.drop_index("idx_room_messages_room_target_created", table_name="room_messages")
    op.drop_table("room_messages")
