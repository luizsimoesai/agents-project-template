"""CredentialService: env precedence, encryption at rest, masking, change log."""

import base64
import logging
import uuid
from typing import Any

import pytest
from fastapi import HTTPException

from src.core.crypto import decrypt, load_master_key, provider_aad
from src.core.settings import Settings
from src.models.provider_credential import ProviderCredential
from src.services.credential_service import (
    CredentialService,
    CredentialSource,
    MissingCredentialError,
    UndecryptableCredentialError,
    mask,
)

KEY_B64 = base64.b64encode(b"\x07" * 32).decode()
OPENAI_KEY = "sk-proj-abcdefghijklmnop1234"
ACTOR = uuid.uuid4()


class _Result:
    def __init__(self, rows: list[Any]) -> None:
        self._rows = rows

    def scalars(self) -> "_Result":
        return self

    def all(self) -> list[Any]:
        return self._rows


class FakeSession:
    """In-memory stand-in for the few AsyncSession calls the service makes."""

    def __init__(self) -> None:
        self.rows: dict[str, ProviderCredential] = {}
        self.commits = 0

    async def get(self, _model: type, key: str) -> ProviderCredential | None:
        return self.rows.get(key)

    async def execute(self, _stmt: object) -> _Result:
        return _Result(list(self.rows.values()))

    def add(self, row: ProviderCredential) -> None:
        self.rows[row.provider] = row

    async def delete(self, row: ProviderCredential) -> None:
        self.rows.pop(row.provider, None)

    async def commit(self) -> None:
        self.commits += 1


def _settings(**kw: Any) -> Settings:
    base: dict[str, Any] = {
        "jwt_secret_key": "x" * 64,
        "postgres_password": "pw",
        "secrets_encryption_key": KEY_B64,
    }
    base.update(kw)
    return Settings(_env_file=None, **base)  # type: ignore[call-arg]


def _svc(
    session: FakeSession | None = None,
    environ: dict[str, str] | None = None,
    **settings_kw: Any,
) -> CredentialService:
    return CredentialService(
        session or FakeSession(),  # type: ignore[arg-type]
        environ=environ or {},
        settings=_settings(**settings_kw),
    )


async def _save_openai(svc: CredentialService, key: str = OPENAI_KEY) -> None:
    await svc.upsert("openai", api_key=key, base_url=None, actor_id=ACTOR)


def test_mask() -> None:
    assert mask("sk-ant-api03-zzzz-a1b2") == "sk-…a1b2"
    assert mask("short") == "…rt"


async def test_env_wins_over_db() -> None:
    session = FakeSession()
    await _save_openai(_svc(session))
    env_key = "sk-env-override-key-9999"
    svc = _svc(session, environ={"OPENAI_API_KEY": env_key})
    resolved = await svc.resolve("openai")
    assert resolved.api_key == env_key
    assert resolved.source is CredentialSource.ENV
    assert resolved.revision == 0


async def test_env_provider_not_editable_and_upsert_409() -> None:
    svc = _svc(environ={"ANTHROPIC_API_KEY": "sk-ant-env-1234567890"})
    status = {s.provider: s for s in await svc.list()}["anthropic"]
    assert status.source is CredentialSource.ENV
    assert status.editable is False
    with pytest.raises(HTTPException) as exc:
        await svc.upsert("anthropic", api_key="x" * 20, base_url=None, actor_id=ACTOR)
    assert exc.value.status_code == 409  # noqa: PLR2004
    assert exc.value.detail == "Configured via environment"


async def test_delete_env_provider_409() -> None:
    svc = _svc(environ={"OLLAMA_BASE_URL": "http://localhost:11434"})
    with pytest.raises(HTTPException) as exc:
        await svc.delete("ollama", actor_id=ACTOR)
    assert exc.value.status_code == 409  # noqa: PLR2004


async def test_list_never_contains_plaintext() -> None:
    session = FakeSession()
    svc = _svc(session, environ={"ANTHROPIC_API_KEY": "sk-ant-env-secret-4321"})
    await _save_openai(svc)
    dumped = "".join(s.model_dump_json() for s in await svc.list())
    assert OPENAI_KEY not in dumped
    assert "sk-ant-env-secret-4321" not in dumped
    statuses = {s.provider: s for s in await svc.list()}
    assert statuses["openai"].masked == "sk-…1234"
    assert statuses["openai"].source is CredentialSource.DB


async def test_upsert_encrypts_with_provider_aad() -> None:
    session = FakeSession()
    await _save_openai(_svc(session))
    blob = session.rows["openai"].encrypted_api_key
    assert blob is not None
    keys = {1: load_master_key(KEY_B64)}
    assert decrypt(blob, aad=provider_aad("openai"), keys=keys) == OPENAI_KEY
    with pytest.raises(Exception, match="cannot be decrypted"):
        decrypt(blob, aad=provider_aad("anthropic"), keys=keys)


async def test_upsert_strips_whitespace() -> None:
    session = FakeSession()
    svc = _svc(session)
    await _save_openai(svc, key=f"  {OPENAI_KEY}\n")
    assert (await svc.resolve("openai")).api_key == OPENAI_KEY
    assert session.rows["openai"].key_last4 == "1234"


async def test_upsert_bumps_revision() -> None:
    session = FakeSession()
    svc = _svc(session)
    await _save_openai(svc)
    first = (await svc.resolve("openai")).revision
    await _save_openai(svc, key="sk-proj-second-key-000000")
    resolved = await svc.resolve("openai")
    assert resolved.revision == first + 1
    assert resolved.api_key == "sk-proj-second-key-000000"
    assert session.rows["openai"].updated_by == ACTOR


async def test_change_log_has_no_value(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO, logger="src.credentials")
    session = FakeSession()
    svc = _svc(session)
    await _save_openai(svc)
    await _save_openai(svc)
    await svc.delete("openai", actor_id=ACTOR)
    text = caplog.text
    assert f"provider_credential.created provider=openai user_id={ACTOR}" in text
    assert "provider_credential.updated provider=openai" in text
    assert "provider_credential.deleted provider=openai" in text
    assert OPENAI_KEY not in text


async def test_undecryptable_row_listed_not_raised() -> None:
    session = FakeSession()
    await _save_openai(_svc(session))
    other_key = base64.b64encode(b"\x09" * 32).decode()
    svc = _svc(session, secrets_encryption_key=other_key)
    status = {s.provider: s for s in await svc.list()}["openai"]
    assert status.status == "undecryptable"
    assert status.masked == "…1234"


async def test_resolve_undecryptable_raises_readable() -> None:
    session = FakeSession()
    await _save_openai(_svc(session))
    svc = _svc(session, secrets_encryption_key=None)
    with pytest.raises(UndecryptableCredentialError) as exc:
        await svc.resolve("openai")
    assert str(exc.value) == (
        "Credential for provider 'openai' cannot be decrypted. "
        "Re-enter it in Admin → Providers."
    )


async def test_resolve_missing_raises_readable() -> None:
    with pytest.raises(MissingCredentialError) as exc:
        await _svc().resolve("anthropic")
    assert str(exc.value) == (
        "No API key configured for provider 'anthropic'. Add one in Admin → Providers."
    )


async def test_resolve_unmanaged_provider_defers_to_sdk() -> None:
    resolved = await _svc().resolve("together")
    assert resolved.api_key is None
    assert resolved.source is CredentialSource.NONE


async def test_upsert_without_valid_master_key_returns_409() -> None:
    svc = _svc(secrets_encryption_key="not-a-valid-key")
    with pytest.raises(HTTPException) as exc:
        await _save_openai(svc)
    assert exc.value.status_code == 409  # noqa: PLR2004
    assert exc.value.detail == (
        "SECRETS_ENCRYPTION_KEY is missing or invalid. Run make setup."
    )


async def test_ollama_requires_base_url_and_stores_no_key() -> None:
    session = FakeSession()
    svc = _svc(session)
    with pytest.raises(HTTPException) as exc:
        await svc.upsert("ollama", api_key=None, base_url=" ", actor_id=ACTOR)
    assert exc.value.status_code == 422  # noqa: PLR2004
    await svc.upsert(
        "ollama", api_key=None, base_url="http://localhost:11434 ", actor_id=ACTOR
    )
    resolved = await svc.resolve("ollama")
    assert resolved.base_url == "http://localhost:11434"
    assert resolved.api_key is None
    assert session.rows["ollama"].encrypted_api_key is None


async def test_ollama_unconfigured_resolves_to_default_url() -> None:
    resolved = await _svc().resolve("ollama")
    assert resolved.base_url == "http://localhost:11434"
    assert resolved.source is CredentialSource.NONE


async def test_api_key_provider_requires_key() -> None:
    with pytest.raises(HTTPException) as exc:
        await _svc().upsert("openai", api_key="   ", base_url=None, actor_id=ACTOR)
    assert exc.value.status_code == 422  # noqa: PLR2004


async def test_unknown_provider_404() -> None:
    with pytest.raises(HTTPException) as exc:
        await _svc().upsert("nope", api_key="x" * 20, base_url=None, actor_id=ACTOR)
    assert exc.value.status_code == 404  # noqa: PLR2004


async def test_delete_unconfigured_404() -> None:
    with pytest.raises(HTTPException) as exc:
        await _svc().delete("openai", actor_id=ACTOR)
    assert exc.value.status_code == 404  # noqa: PLR2004


async def test_fake_only_when_enabled() -> None:
    assert "fake" not in _svc().available_providers()
    svc = _svc(env_mode="TEST", fake_llm_enabled=True)
    assert "fake" in svc.available_providers()


async def test_configured_providers() -> None:
    session = FakeSession()
    svc = _svc(session, environ={"ANTHROPIC_API_KEY": "sk-ant-env-1234567890"})
    await _save_openai(svc)
    assert await svc.configured_providers() == {"anthropic", "openai"}
