"""012_drop_qr_auth_sessions: gỡ bảng `qr_auth_sessions` khi chuyển Google OAuth exchange sang signed token và bỏ QR sign-in.

Revision ID: 012
Revises: 011
Create Date: 2026-12-01 23:25:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "012"
down_revision: str | None = "011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("qr_auth_sessions"):
        existing_indexes = {idx["name"] for idx in insp.get_indexes("qr_auth_sessions")}
        if "ix_qr_auth_sessions_secret_token" in existing_indexes:
            op.drop_index("ix_qr_auth_sessions_secret_token", table_name="qr_auth_sessions")
        if "ix_qr_auth_sessions_pair_code" in existing_indexes:
            op.drop_index("ix_qr_auth_sessions_pair_code", table_name="qr_auth_sessions")
        op.drop_table("qr_auth_sessions")


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("qr_auth_sessions"):
        op.create_table(
            "qr_auth_sessions",
            sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
            sa.Column("pair_code", sa.String(length=16), nullable=False),
            sa.Column("secret_token", sa.String(length=96), nullable=False),
            sa.Column("flow", sa.String(length=24), nullable=False),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
            sa.Column(
                "user_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column(
                "room_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("rooms.id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column(
                "member_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("members.id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_qr_auth_sessions_pair_code", "qr_auth_sessions", ["pair_code"], unique=True)
        op.create_index(
            "ix_qr_auth_sessions_secret_token",
            "qr_auth_sessions",
            ["secret_token"],
            unique=True,
        )
