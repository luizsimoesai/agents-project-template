"""This project's Alembic chain: one head, and every model table is in metadata."""

from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

from src.models.user import table_registry

BACKEND = Path(__file__).resolve().parents[1]


def _script() -> ScriptDirectory:
    return ScriptDirectory.from_config(Config(str(BACKEND / "alembic.ini")))


def test_single_head() -> None:
    assert len(_script().get_heads()) == 1


def test_provider_credentials_migration_follows_refresh_jti() -> None:
    rev = _script().get_revision("d1a7c3e9f2b4")
    assert rev is not None
    assert rev.down_revision == "c4f7d2a8e1b3"


def test_provider_credentials_in_metadata() -> None:
    import src.models.provider_credential  # noqa: F401, PLC0415

    table = table_registry.metadata.tables["provider_credentials"]
    assert set(table.c.keys()) == {
        "provider",
        "encrypted_api_key",
        "key_last4",
        "base_url",
        "revision",
        "updated_by",
        "updated_at",
    }
    assert [c.name for c in table.primary_key] == ["provider"]


def test_app_settings_migration_follows_provider_credentials() -> None:
    rev = _script().get_revision("e5b2f8a1c6d3")
    assert rev is not None
    assert rev.down_revision == "d1a7c3e9f2b4"
