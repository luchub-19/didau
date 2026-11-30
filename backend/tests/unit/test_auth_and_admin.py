"""Unit & API tests cho Auth (/api/v1/auth/*), Admin (/api/v1/admin/*) và migration 009."""

import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect

from app.core.auth import (
    create_admin_token,
    hash_password,
    verify_admin_token,
    verify_password,
)

_VERSIONS_DIR = (
    Path(__file__).resolve().parents[3] / "database" / "backend" / "alembic" / "versions"
)


def _load(file_path: Path, mod_name: str):
    spec = importlib.util.spec_from_file_location(mod_name, file_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_password_hash_and_verify() -> None:
    hashed = hash_password("secret123")
    assert hashed.startswith("pbkdf2_sha256$")
    assert verify_password("secret123", hashed) is True
    assert verify_password("wrong", hashed) is False
    assert verify_password("secret123", "invalid-format") is False


def test_admin_token_sign_and_verify() -> None:
    token = create_admin_token("admin", ttl_seconds=60)
    assert verify_admin_token(token) == "admin"
    assert verify_admin_token(token + "tampered") is None
    assert verify_admin_token(None) is None

    expired = create_admin_token("admin", ttl_seconds=-10)
    assert verify_admin_token(expired) is None


def test_migration_009_up_down_up() -> None:
    m9 = _load(_VERSIONS_DIR / "009_users_and_analytics.py", "rev_009_test")
    assert (m9.revision, m9.down_revision) == ("009", "008")

    engine = create_engine("sqlite:///:memory:")
    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            m9.upgrade()
            insp = inspect(conn)
            tables = set(insp.get_table_names())
            assert {"users", "traffic_daily"} <= tables
            user_cols = {c["name"] for c in insp.get_columns("users")}
            assert {
                "id",
                "username",
                "display_name",
                "password_hash",
                "role",
                "is_active",
                "session_token",
                "created_at",
                "updated_at",
                "last_login_at",
            } <= user_cols

            m9.downgrade()
            tables_down = set(inspect(conn).get_table_names())
            assert "users" not in tables_down
            assert "traffic_daily" not in tables_down

            m9.upgrade()
            assert {"users", "traffic_daily"} <= set(inspect(conn).get_table_names())
