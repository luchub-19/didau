"""010_expand_room_message_content: tăng giới hạn nội dung tin nhắn thảo luận từ 200 lên 4000 ký tự.

Revision ID: 010
Revises: 009
Create Date: 2026-12-01 22:05:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "010"
down_revision: str | None = "009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column(
        "room_messages",
        "content",
        existing_type=sa.String(length=200),
        type_=sa.String(length=4000),
        existing_nullable=False,
    )


def downgrade() -> None:
    op.alter_column(
        "room_messages",
        "content",
        existing_type=sa.String(length=4000),
        type_=sa.String(length=200),
        existing_nullable=False,
    )
