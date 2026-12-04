"""018_product_feedback: bảng product_feedback lưu đánh giá sản phẩm từ form sau Export plan.

Revision ID: 018
Revises: 017
Create Date: 2026-12-04 23:55:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "018"
down_revision: str | None = "017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "product_feedback",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("room_id", sa.String(64), nullable=True),
        sa.Column("room_title", sa.String(200), nullable=True),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("friendliness", sa.String(64), nullable=False),
        sa.Column("clarity", sa.String(64), nullable=False),
        sa.Column("favorite_features", sa.JSON(), nullable=False),
        sa.Column("recommend", sa.String(64), nullable=False),
        sa.Column("comment", sa.Text(), nullable=False, server_default=""),
        sa.Column("lang", sa.String(8), nullable=False, server_default="vi"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index("idx_product_feedback_created", "product_feedback", ["created_at"])


def downgrade() -> None:
    op.drop_index("idx_product_feedback_created", table_name="product_feedback")
    op.drop_table("product_feedback")
