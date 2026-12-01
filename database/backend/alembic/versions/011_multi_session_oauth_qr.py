"""011_multi_session_oauth_qr: tách bảng `user_sessions` hỗ trợ đa thiết bị, thêm Google OAuth cho `users` và bảng `qr_auth_sessions`.

Revision ID: 011
Revises: 010
Create Date: 2026-12-01 22:45:00.000000
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "011"
down_revision: str | None = "010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "user_sessions",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token", sa.String(length=128), nullable=False),
        sa.Column("user_agent", sa.String(length=256), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_user_sessions_user_id", "user_sessions", ["user_id"])
    op.create_index("ix_user_sessions_token", "user_sessions", ["token"], unique=True)

    # Chuyển các phiên hiện có trong `users.session_token` sang bảng `user_sessions` trước khi bỏ cột đơn
    bind = op.get_bind()
    users_tbl = sa.table(
        "users",
        sa.column("id", sa.Uuid(as_uuid=True)),
        sa.column("session_token", sa.String()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("last_login_at", sa.DateTime(timezone=True)),
    )
    sessions_tbl = sa.table(
        "user_sessions",
        sa.column("id", sa.Uuid(as_uuid=True)),
        sa.column("user_id", sa.Uuid(as_uuid=True)),
        sa.column("token", sa.String()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("last_used_at", sa.DateTime(timezone=True)),
    )
    legacy_rows = bind.execute(
        sa.select(
            users_tbl.c.id,
            users_tbl.c.session_token,
            users_tbl.c.created_at,
            users_tbl.c.last_login_at,
        ).where(users_tbl.c.session_token.isnot(None))
    ).fetchall()
    for row in legacy_rows:
        ts = row.last_login_at or row.created_at or datetime.now(UTC)
        bind.execute(
            sessions_tbl.insert().values(
                id=uuid4(),
                user_id=row.id,
                token=row.session_token,
                created_at=ts,
                last_used_at=ts,
            )
        )

    op.drop_index("ix_users_session_token", table_name="users")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("session_token")
        batch_op.alter_column(
            "password_hash",
            existing_type=sa.String(length=256),
            nullable=True,
        )
        batch_op.add_column(sa.Column("email", sa.String(length=160), nullable=True))
        batch_op.add_column(sa.Column("google_sub", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("avatar_url", sa.String(length=512), nullable=True))
        batch_op.add_column(
            sa.Column(
                "auth_provider",
                sa.String(length=20),
                nullable=False,
                server_default="local",
            )
        )

    op.create_index("ix_users_email", "users", ["email"])
    op.create_index("ix_users_google_sub", "users", ["google_sub"], unique=True)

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
        "ix_qr_auth_sessions_secret_token", "qr_auth_sessions", ["secret_token"], unique=True
    )


def downgrade() -> None:
    op.drop_index("ix_qr_auth_sessions_secret_token", table_name="qr_auth_sessions")
    op.drop_index("ix_qr_auth_sessions_pair_code", table_name="qr_auth_sessions")
    op.drop_table("qr_auth_sessions")

    op.drop_index("ix_users_google_sub", table_name="users")
    op.drop_index("ix_users_email", table_name="users")

    bind = op.get_bind()
    sessions_tbl = sa.table(
        "user_sessions",
        sa.column("user_id", sa.Uuid(as_uuid=True)),
        sa.column("token", sa.String()),
        sa.column("created_at", sa.DateTime(timezone=True)),
    )
    latest_tokens = bind.execute(
        sa.select(sessions_tbl.c.user_id, sessions_tbl.c.token).order_by(
            sessions_tbl.c.created_at.asc()
        )
    ).fetchall()
    token_by_user: dict[object, str] = {}
    for row in latest_tokens:
        token_by_user[row[0]] = row[1]

    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("auth_provider")
        batch_op.drop_column("avatar_url")
        batch_op.drop_column("google_sub")
        batch_op.drop_column("email")
        batch_op.alter_column(
            "password_hash",
            existing_type=sa.String(length=256),
            nullable=False,
        )
        batch_op.add_column(sa.Column("session_token", sa.String(length=128), nullable=True))

    op.create_index("ix_users_session_token", "users", ["session_token"], unique=True)

    users_tbl = sa.table(
        "users",
        sa.column("id", sa.Uuid(as_uuid=True)),
        sa.column("session_token", sa.String()),
    )
    for uid, tok in token_by_user.items():
        bind.execute(users_tbl.update().where(users_tbl.c.id == uid).values(session_token=tok))

    op.drop_index("ix_user_sessions_token", table_name="user_sessions")
    op.drop_index("ix_user_sessions_user_id", table_name="user_sessions")
    op.drop_table("user_sessions")
