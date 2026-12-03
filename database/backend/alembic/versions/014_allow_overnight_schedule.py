"""014_allow_overnight_schedule: cho phép slot lịch trình kéo dài qua 00:00 (end_minute < start_minute).

Revision ID: 014
Revises: 013
Create Date: 2026-12-03 14:06:00.000000
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "014"
down_revision: str | None = "013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("chk_schedule_minutes", "schedule_items", type_="check")
    op.create_check_constraint(
        "chk_schedule_minutes",
        "schedule_items",
        "start_minute != end_minute",
    )


def downgrade() -> None:
    op.drop_constraint("chk_schedule_minutes", "schedule_items", type_="check")
    op.create_check_constraint(
        "chk_schedule_minutes",
        "schedule_items",
        "start_minute < end_minute",
    )
