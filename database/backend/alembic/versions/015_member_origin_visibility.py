"""015_member_origin_visibility: add origin_visibility (HIDDEN / AREA / EXACT) to members.

Revision ID: 015
Revises: 014
Create Date: 2026-12-03 22:40:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "015"
down_revision: str | None = "014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "members",
        sa.Column(
            "origin_visibility",
            sa.String(length=16),
            nullable=False,
            server_default="HIDDEN",
        ),
    )
    op.create_check_constraint(
        "chk_members_origin_visibility",
        "members",
        "origin_visibility IN ('HIDDEN', 'AREA', 'EXACT')",
    )


def downgrade() -> None:
    op.drop_constraint("chk_members_origin_visibility", "members", type_="check")
    op.drop_column("members", "origin_visibility")
