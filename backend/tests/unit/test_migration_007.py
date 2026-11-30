"""Migration 007 (T-118, CR-20): cột `places.brand_key` — lên → xuống → lên trên SQLite; schema kiểm khoá hợp lệ."""

import importlib.util
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect

from app.schemas.place import CreatePlaceRequest

_VERSIONS_DIR = Path(__file__).resolve().parents[3] / "database" / "backend" / "alembic" / "versions"


def _load(file_path: str, mod_name: str):
    spec = importlib.util.spec_from_file_location(mod_name, file_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_migration_007_up_down_up() -> None:
    chain = [
        _load(str(_VERSIONS_DIR / f"{name}.py"), f"rev_{name}_t118")
        for name in (
            "001_initial_schema",
            "002_map_decide_autoplan",
            "003_reason_codes",
            "004_phase6_members_origin_state_version",
            "005_travel_legs",
            "006_pois_search",
        )
    ]
    m7 = _load(str(_VERSIONS_DIR / "007_place_brand_key.py"), "rev_007_t118")
    assert (m7.revision, m7.down_revision) == ("007", "006")

    engine = create_engine("sqlite:///:memory:")
    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            for mod in chain:
                mod.upgrade()
            assert "brand_key" not in {c["name"] for c in inspect(conn).get_columns("places")}
            m7.upgrade()
            col = next(c for c in inspect(conn).get_columns("places") if c["name"] == "brand_key")
            assert col["nullable"] is True
            m7.downgrade()
            assert "brand_key" not in {c["name"] for c in inspect(conn).get_columns("places")}
            m7.upgrade()
            assert "brand_key" in {c["name"] for c in inspect(conn).get_columns("places")}


@pytest.mark.parametrize("key", ["phuc-long", "kfc", "7-eleven", "the-coffee-house"])
def test_create_place_accepts_brand_key(key: str) -> None:
    assert CreatePlaceRequest(name="Q", brand_key=key).brand_key == key


@pytest.mark.parametrize("key", ["Phuc Long", "../etc", "a/b", "-x", "x-", "a--b", "é", ""])
def test_create_place_rejects_unsafe_brand_key(key: str) -> None:
    # khoá này thành tên tệp ảnh ở FE (`/brands/<key>.webp`) nên chỉ nhận [a-z0-9-]
    with pytest.raises(ValidationError):
        CreatePlaceRequest(name="Q", brand_key=key)
