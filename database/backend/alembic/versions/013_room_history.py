"""013_room_history: bảng `room_history` lưu lịch sử thao tác quan trọng trong phòng (xóa địa điểm, đổi thứ tự chặng, đổi lịch).

Revision ID: 013
Revises: 012
Create Date: 2026-12-02 11:50:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "013"
down_revision: str | None = "012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("room_history"):
        op.create_table(
            "room_history",
            sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
            sa.Column(
                "room_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("rooms.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "member_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("members.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("actor_nickname", sa.String(length=100), nullable=False),
            sa.Column("actor_avatar_url", sa.String(length=500), nullable=True),
            sa.Column("action_type", sa.String(length=40), nullable=False),
            sa.Column("summary", sa.String(length=300), nullable=False),
            sa.Column("details", sa.JSON(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )
        op.create_index(
            "ix_room_history_room_created",
            "room_history",
            ["room_id", "created_at"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("room_history"):
        existing_indexes = {idx["name"] for idx in insp.get_indexes("room_history")}
        if "ix_room_history_room_created" in existing_indexes:
            op.drop_index("ix_room_history_room_created", table_name="room_history")
        op.drop_table("room_history")
