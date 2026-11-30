"""Migration 008 (T2.1): bảng `room_messages` và `venue_notes` — lên → xuống → lên trên SQLite."""

import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect

_VERSIONS_DIR = Path(__file__).resolve().parents[3] / "database" / "backend" / "alembic" / "versions"


def _load(file_path: str, mod_name: str):
    spec = importlib.util.spec_from_file_location(mod_name, file_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_migration_008_up_down_up() -> None:
    chain = [
        _load(str(_VERSIONS_DIR / f"{name}.py"), f"rev_{name}_t21")
        for name in (
            "001_initial_schema",
            "002_map_decide_autoplan",
            "003_reason_codes",
            "004_phase6_members_origin_state_version",
            "005_travel_legs",
            "006_pois_search",
            "007_place_brand_key",
        )
    ]
    m8 = _load(str(_VERSIONS_DIR / "008_focus_discussion.py"), "rev_008_t21")
    assert (m8.revision, m8.down_revision) == ("008", "007")

    engine = create_engine("sqlite:///:memory:")
    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            for mod in chain:
                mod.upgrade()

            tables_before = set(inspect(conn).get_table_names())
            assert "room_messages" not in tables_before
            assert "venue_notes" not in tables_before

            m8.upgrade()
            insp = inspect(conn)
            tables_after = set(insp.get_table_names())
            assert "room_messages" in tables_after
            assert "venue_notes" in tables_after

            msg_cols = {c["name"] for c in insp.get_columns("room_messages")}
            assert {
                "id",
                "room_id",
                "target_id",
                "sender_id",
                "sender_name",
                "tag",
                "content",
                "created_at",
            }.issubset(msg_cols)

            note_cols = {c["name"] for c in insp.get_columns("venue_notes")}
            assert {"id", "room_id", "venue_id", "content", "updated_by", "updated_at"}.issubset(
                note_cols
            )

            m8.downgrade()
            tables_down = set(inspect(conn).get_table_names())
            assert "room_messages" not in tables_down
            assert "venue_notes" not in tables_down

            m8.upgrade()
            tables_reup = set(inspect(conn).get_table_names())
            assert "room_messages" in tables_reup
            assert "venue_notes" in tables_reup
