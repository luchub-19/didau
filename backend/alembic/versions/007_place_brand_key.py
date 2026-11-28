"""007_place_brand_key: cột `places.brand_key` (gđ10, CR-20, T-118)

Khoá thương hiệu của quán (cùng giá trị `Poi.brand_key`, vd. "phuc-long") để frontend chọn ảnh đại diện thương
hiệu. Quán đã có trong phòng giữ NULL (không điền ngược); không chỉ mục vì không bao giờ lọc theo cột này.

Revision ID: 007
Revises: 006
Create Date: 2026-11-28 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "007"
down_revision: str | None = "006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("places") as batch_op:
        batch_op.add_column(sa.Column("brand_key", sa.String(length=120), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("places") as batch_op:
        batch_op.drop_column("brand_key")
