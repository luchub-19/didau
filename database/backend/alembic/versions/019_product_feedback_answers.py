"""019_product_feedback_answers: thêm cột answers JSON lưu chi tiết điểm từng tiêu chí khảo sát (13 câu).

Revision ID: 019
Revises: 018
Create Date: 2026-12-05 00:08:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "019"
down_revision: str | None = "018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "product_feedback",
        sa.Column("answers", sa.JSON(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("product_feedback", "answers")
