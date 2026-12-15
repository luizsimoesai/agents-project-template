"""/api/v1/setup: public status, admin-only progress, catalogue and model step."""

import logging
import uuid
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import HTTPException

from src.api.routes.setup import get_ollama_models, warn_if_unclaimed
from src.core.security import get_current_admin
from src.schemas.setup import SetupStatus
from src.schemas.user import UserRead
from src.services.credential_service import CredentialService, get_credential_service
from src.services.model_service import ModelService, get_model_service
from src.services.setup_service import SetupService, get_setup_service

ADMIN = UserRead(
    id=uuid.uuid4(),
    name="Admin",
    email="admin@example.com",
    is_admin=True,
    is_active=True,
    created_at=datetime(2026, 1, 1, tzinfo=UTC),
)
STATUS = SetupStatus(
    needs_admin=True,
    onboarding_status="pending",
    onboarding_step="account",
    has_models=False,
)


def _deny() -> None:
    raise HTTPException(403, "Admin access required")


@pytest.fixture
def setup_svc() -> AsyncMock:
    mock = AsyncMock(spec=SetupService)
    mock.get_status.return_value = STATUS
    mock.set_progress.return_value = STATUS.model_copy(
        update={"onboarding_status": "in_progress", "onboarding_step": "models"}
    )
    return mock


@pytest.fixture
def creds() -> AsyncMock:
    mock = AsyncMock(spec=CredentialService)
    mock.configured_providers.return_value = {"openai"}
    return mock


@pytest.fixture
def models() -> AsyncMock:
    mock = AsyncMock(spec=ModelService)
    mock.list_all_models.return_value = []
    mock.apply_models.return_value = []
    return mock


def _client(app: Any) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://t"
    )


@pytest.fixture
def client(
    test_app: Any, setup_svc: AsyncMock, creds: AsyncMock, models: AsyncMock
) -> httpx.AsyncClient:
    test_app.dependency_overrides[get_setup_service] = lambda: setup_svc
    test_app.dependency_overrides[get_credential_service] = lambda: creds
    test_app.dependency_overrides[get_model_service] = lambda: models
    test_app.dependency_overrides[get_current_admin] = lambda: ADMIN
    test_app.dependency_overrides[get_ollama_models] = lambda: _no_ollama_models
    return _client(test_app)


async def _no_ollama_models() -> list[str]:
    return []


async def test_status_is_public_with_four_keys(
    test_app: Any, setup_svc: AsyncMock
) -> None:
    test_app.dependency_overrides[get_setup_service] = lambda: setup_svc
    test_app.dependency_overrides[get_current_admin] = _deny
    resp = await _client(test_app).get("/api/v1/setup/status")
    assert resp.status_code == 200  # noqa: PLR2004
    assert set(resp.json()) == {
        "needs_admin",
        "onboarding_status",
        "onboarding_step",
        "has_models",
    }


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("PATCH", "/api/v1/setup/progress"),
        ("GET", "/api/v1/setup/catalog"),
        ("POST", "/api/v1/setup/models"),
    ],
)
async def test_admin_routes_forbidden_for_non_admin(
    test_app: Any, method: str, path: str
) -> None:
    test_app.dependency_overrides[get_current_admin] = _deny
    resp = await _client(test_app).request(method, path, json={})
    assert resp.status_code == 403  # noqa: PLR2004


async def test_progress(client: httpx.AsyncClient, setup_svc: AsyncMock) -> None:
    resp = await client.patch(
        "/api/v1/setup/progress", json={"status": "in_progress", "step": "models"}
    )
    assert resp.status_code == 200  # noqa: PLR2004
    setup_svc.set_progress.assert_awaited_once_with("in_progress", "models")


async def test_catalog_filtered_by_configured_providers(
    client: httpx.AsyncClient,
) -> None:
    entries = (await client.get("/api/v1/setup/catalog")).json()
    assert entries
    assert {e["provider"] for e in entries} == {"openai"}
    assert sum(e["is_default"] for e in entries) == 1
    assert all(e["already_added"] is False for e in entries)


async def test_catalog_marks_already_added(
    client: httpx.AsyncClient, models: AsyncMock, model_factory: Any
) -> None:
    existing = model_factory(model_id="openai:gpt-6.2-sol")
    existing.created_at = existing.updated_at = datetime(2026, 1, 1, tzinfo=UTC)
    models.list_all_models.return_value = [existing]
    entries = {
        e["model_id"]: e for e in (await client.get("/api/v1/setup/catalog")).json()
    }
    assert entries["openai:gpt-6.2-sol"]["already_added"] is True


async def test_catalog_adds_ollama_entry(
    client: httpx.AsyncClient, creds: AsyncMock
) -> None:
    creds.configured_providers.return_value = {"ollama"}
    resp = await client.get(
        "/api/v1/setup/catalog", params={"ollama_model": "llama3.2"}
    )
    entries = resp.json()
    assert [e["model_id"] for e in entries] == ["ollama:llama3.2"]
    assert entries[0]["is_default"] is True


async def test_catalog_lists_installed_ollama_models_without_a_typed_name(
    test_app: Any, client: httpx.AsyncClient, creds: AsyncMock
) -> None:
    # After a resume (new browser) the typed model name is gone; the server
    # still offers what Ollama has installed.
    creds.configured_providers.return_value = {"ollama"}

    async def installed() -> list[str]:
        return ["llama3.2", "qwen3.5:0.8b"]

    test_app.dependency_overrides[get_ollama_models] = lambda: installed
    resp = await client.get("/api/v1/setup/catalog")
    assert [e["model_id"] for e in resp.json()] == [
        "ollama:llama3.2",
        "ollama:qwen3.5:0.8b",
    ]


async def test_catalog_typed_ollama_name_is_not_duplicated(
    test_app: Any, client: httpx.AsyncClient, creds: AsyncMock
) -> None:
    creds.configured_providers.return_value = {"ollama"}

    async def installed() -> list[str]:
        return ["llama3.2"]

    test_app.dependency_overrides[get_ollama_models] = lambda: installed
    resp = await client.get(
        "/api/v1/setup/catalog", params={"ollama_model": "llama3.2"}
    )
    assert [e["model_id"] for e in resp.json()] == ["ollama:llama3.2"]


async def test_catalog_skips_ollama_lookup_when_not_connected(
    test_app: Any, client: httpx.AsyncClient
) -> None:
    async def boom() -> list[str]:
        raise AssertionError("Ollama must not be queried")

    test_app.dependency_overrides[get_ollama_models] = lambda: boom
    resp = await client.get("/api/v1/setup/catalog")
    assert resp.status_code == 200  # noqa: PLR2004


async def test_models_default_must_be_selected(
    client: httpx.AsyncClient, models: AsyncMock
) -> None:
    body = {
        "models": [
            {
                "model_id": "openai:gpt-6.2-sol",
                "display_name": "GPT-6.2 Sol",
                "provider": "openai",
            }
        ],
        "default_model_id": "openai:gpt-6-luna",
    }
    resp = await client.post("/api/v1/setup/models", json=body)
    assert resp.status_code == 422  # noqa: PLR2004
    models.apply_models.assert_not_called()


async def test_models_applies(client: httpx.AsyncClient, models: AsyncMock) -> None:
    body = {
        "models": [
            {
                "model_id": "openai:gpt-6.2-sol",
                "display_name": "GPT-6.2 Sol",
                "provider": "openai",
            }
        ],
        "default_model_id": "openai:gpt-6.2-sol",
    }
    resp = await client.post("/api/v1/setup/models", json=body)
    assert resp.status_code == 200  # noqa: PLR2004
    entries, default = models.apply_models.call_args.args
    assert [e.model_id for e in entries] == ["openai:gpt-6.2-sol"]
    assert default == "openai:gpt-6.2-sol"


BANNER = "No account exists. The first person to open /setup becomes admin."


@pytest.mark.parametrize(
    ("production", "users", "warned"),
    [(True, 0, True), (True, 1, False), (False, 0, False)],
)
async def test_startup_warning(
    caplog: pytest.LogCaptureFixture, production: bool, users: int, warned: bool
) -> None:
    caplog.set_level(logging.WARNING)

    async def count() -> int:
        return users

    await warn_if_unclaimed(is_production=production, count_users=count)
    assert (BANNER in caplog.text) is warned
    if warned:
        assert "=" * 72 in caplog.text
        assert "Run create-admin now." in caplog.text
