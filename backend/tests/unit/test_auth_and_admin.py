"""Unit & API tests cho Auth (/api/v1/auth/*), Admin (/api/v1/admin/*), OAuth & migrations 009/011/012."""

import importlib.util
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.core.auth import (
    create_admin_token,
    create_oauth_exchange_token,
    create_oauth_state,
    hash_password,
    verify_admin_token,
    verify_oauth_exchange_token,
    verify_oauth_state,
    verify_password,
)
from app.core.database import Base
from app.domain.models.user import User, UserSession
from app.main import app

_VERSIONS_DIR = (
    Path(__file__).resolve().parents[3] / "database" / "backend" / "alembic" / "versions"
)


def _load(file_path: Path, mod_name: str):
    spec = importlib.util.spec_from_file_location(mod_name, file_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class _SyncAsAsyncSession:
    """Adapter bọc SQLAlchemy Session đồng bộ (SQLite :memory:) sang AsyncSession cho API tests."""

    def __init__(self, sync_session: Session) -> None:
        self._s = sync_session

    def add(self, instance) -> None:
        self._s.add(instance)

    async def execute(self, statement, params=None):
        return self._s.execute(statement, params or {})

    async def scalar(self, statement, params=None):
        return self._s.scalar(statement, params or {})

    async def get(self, entity, ident):
        return self._s.get(entity, ident)

    async def delete(self, instance) -> None:
        self._s.delete(instance)

    async def flush(self) -> None:
        self._s.flush()

    async def refresh(self, instance) -> None:
        self._s.refresh(instance)

    async def commit(self) -> None:
        self._s.commit()

    async def rollback(self) -> None:
        self._s.rollback()


def _make_auth_test_client():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(
        engine,
        tables=[
            User.__table__,
            UserSession.__table__,
        ],
    )
    sync_session = Session(engine, expire_on_commit=False)
    async_adapter = _SyncAsAsyncSession(sync_session)

    async def _override_get_db():
        try:
            yield async_adapter
            await async_adapter.commit()
        except Exception:
            await async_adapter.rollback()
            raise

    app.dependency_overrides[get_db] = _override_get_db
    return engine, sync_session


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


def test_oauth_state_and_exchange_sign_and_verify() -> None:
    state = create_oauth_state("https://tripper.vercel.app", "https://api.example.com/cb")
    assert verify_oauth_state(state) == (
        "https://tripper.vercel.app",
        "https://api.example.com/cb",
    )
    assert verify_oauth_state(state + "x") is None
    assert verify_oauth_state(None) is None
    expired = create_oauth_state("https://tripper.vercel.app", "https://api.example.com/cb", -5)
    assert verify_oauth_state(expired) is None

    ex = create_oauth_exchange_token("user-123")
    assert verify_oauth_exchange_token(ex) == "user-123"
    # Dùng 1 lần duy nhất
    assert verify_oauth_exchange_token(ex) is None
    assert verify_oauth_exchange_token(ex + "x") is None
    assert verify_oauth_exchange_token(create_oauth_exchange_token("user-123", -5)) is None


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


def test_migration_011_and_012_up_down_up() -> None:
    chain = [
        _load(_VERSIONS_DIR / f"{name}.py", f"rev_{name}_m12")
        for name in (
            "001_initial_schema",
            "002_map_decide_autoplan",
            "003_reason_codes",
            "004_phase6_members_origin_state_version",
            "005_travel_legs",
            "006_pois_search",
            "007_place_brand_key",
            "008_focus_discussion",
            "009_users_and_analytics",
        )
    ]
    m10 = _load(_VERSIONS_DIR / "010_expand_room_message_content.py", "rev_010_m12")
    m11 = _load(_VERSIONS_DIR / "011_multi_session_oauth_qr.py", "rev_011_test")
    m12 = _load(_VERSIONS_DIR / "012_drop_qr_auth_sessions.py", "rev_012_test")
    assert (m10.revision, m10.down_revision) == ("010", "009")
    assert (m11.revision, m11.down_revision) == ("011", "010")
    assert (m12.revision, m12.down_revision) == ("012", "011")

    engine = create_engine("sqlite:///:memory:")
    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            for mod in chain:
                mod.upgrade()

            legacy_uid = uuid4()
            conn.execute(
                text(
                    "INSERT INTO users (id, username, password_hash, role, is_active, session_token) "
                    "VALUES (:id, 'legacy_user', 'hash', 'USER', 1, 'legacy-tok-1')"
                ),
                {"id": legacy_uid.hex},
            )

            m11.upgrade()
            insp = inspect(conn)
            assert {"user_sessions", "qr_auth_sessions"} <= set(insp.get_table_names())

            user_cols = {c["name"]: c for c in insp.get_columns("users")}
            assert "session_token" not in user_cols
            assert {"email", "google_sub", "avatar_url", "auth_provider"} <= set(user_cols.keys())
            assert user_cols["password_hash"]["nullable"] is True

            migrated_tok = conn.execute(
                text("SELECT token FROM user_sessions WHERE user_id = :uid"),
                {"uid": legacy_uid.hex},
            ).scalar_one()
            assert migrated_tok == "legacy-tok-1"

            m12.upgrade()
            assert "qr_auth_sessions" not in set(inspect(conn).get_table_names())
            assert "user_sessions" in set(inspect(conn).get_table_names())

            m12.downgrade()
            assert "qr_auth_sessions" in set(inspect(conn).get_table_names())

            m11.downgrade()
            tables_down = set(inspect(conn).get_table_names())
            assert "user_sessions" not in tables_down
            assert "qr_auth_sessions" not in tables_down
            restored_tok = conn.execute(
                text("SELECT session_token FROM users WHERE id = :uid"),
                {"uid": legacy_uid.hex},
            ).scalar_one()
            assert restored_tok == "legacy-tok-1"

            m11.upgrade()
            m12.upgrade()
            final_tables = set(inspect(conn).get_table_names())
            assert "user_sessions" in final_tables
            assert "qr_auth_sessions" not in final_tables


@pytest.mark.asyncio
async def test_multi_device_sessions_and_selective_logout() -> None:
    engine, sync_session = _make_auth_test_client()
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            reg = await client.post(
                "/api/v1/auth/register",
                json={"username": "multi_user", "password": "secret123"},
            )
            assert reg.status_code == 201
            token_a = reg.json()["token"]

            login_b = await client.post(
                "/api/v1/auth/login",
                json={"username": "multi_user", "password": "secret123"},
            )
            assert login_b.status_code == 200
            token_b = login_b.json()["token"]
            assert token_b != token_a

            assert (await client.get("/api/v1/auth/me", headers={"X-User-Token": token_a})).status_code == 200
            assert (await client.get("/api/v1/auth/me", headers={"X-User-Token": token_b})).status_code == 200

            rows = sync_session.scalars(select(UserSession)).all()
            assert len(rows) == 2

            out_b = await client.post("/api/v1/auth/logout", headers={"X-User-Token": token_b})
            assert out_b.status_code == 200

            assert (await client.get("/api/v1/auth/me", headers={"X-User-Token": token_b})).status_code == 401
            assert (await client.get("/api/v1/auth/me", headers={"X-User-Token": token_a})).status_code == 200
    finally:
        app.dependency_overrides.clear()
        sync_session.close()
        engine.dispose()


@pytest.mark.asyncio
async def test_google_oauth_callback_and_exchange(monkeypatch) -> None:
    from app.api.v1 import auth as auth_api_mod
    from app.config import get_settings

    engine, sync_session = _make_auth_test_client()
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-client-secret")
    get_settings.cache_clear()

    async def _fake_exchange(_code: str, _redirect_uri: str):
        return {
            "sub": "google-sub-999",
            "email": "MinhKhoa@example.com",
            "name": "Minh Khoa",
            "picture": "https://example.com/avatar.png",
        }

    monkeypatch.setattr(auth_api_mod, "_exchange_google_code", _fake_exchange)

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            providers = await client.get("/api/v1/auth/providers")
            assert providers.status_code == 200
            assert providers.json() == {"google_enabled": True}

            start = await client.get(
                "/api/v1/auth/google/login",
                params={"origin": "http://localhost:5173"},
                follow_redirects=False,
            )
            assert start.status_code == 302
            loc = start.headers["location"]
            assert "accounts.google.com/o/oauth2/v2/auth" in loc
            import urllib.parse

            state = urllib.parse.unquote(loc.split("state=")[1].split("&")[0])

            cb = await client.get(
                "/api/v1/auth/google/callback",
                params={"code": "google-auth-code", "state": state},
                follow_redirects=False,
            )
            assert cb.status_code == 302
            cb_loc = cb.headers["location"]
            assert cb_loc.startswith("http://localhost:5173/?oauth_code=")
            oauth_code = urllib.parse.parse_qs(urllib.parse.urlsplit(cb_loc).query)["oauth_code"][0]

            ex = await client.post("/api/v1/auth/google/exchange", json={"code": oauth_code})
            assert ex.status_code == 200
            body = ex.json()
            assert body["user"]["username"] == "minhkhoa"
            assert body["user"]["auth_provider"] == "google"
            assert body["user"]["email"] == "MinhKhoa@example.com"
            assert (await client.get("/api/v1/auth/me", headers={"X-User-Token": body["token"]})).status_code == 200

            # Mã trao đổi dùng 1 lần, gọi lại phải lỗi 400
            ex_again = await client.post("/api/v1/auth/google/exchange", json={"code": oauth_code})
            assert ex_again.status_code == 400
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()
        sync_session.close()
        engine.dispose()
