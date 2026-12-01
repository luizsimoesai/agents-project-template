"""Integration tests for /api/v1/providers (admin only, password-confirmed writes)."""

import uuid
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import HTTPException

from src.api.deps import PasswordVerifier, get_password_verifier
from src.core.security import get_current_admin, get_current_user
from src.schemas.provider import CredentialSource, ProviderStatus
from src.schemas.user import UserRead
from src.services.credential_service import (
    CredentialService,
    ResolvedCredential,
    get_credential_service,
)

SECRET = "sk-proj-route-secret-5678"
ADMIN = UserRead(
    id=uuid.uuid4(),
    name="Admin",
    email="admin@example.com",
    is_admin=True,
    is_active=True,
    created_at=datetime(2026, 1, 1, tzinfo=UTC),
)


def _status(**kw: Any) -> ProviderStatus:
    base: dict[str, Any] = {
        "provider": "openai",
        "source": CredentialSource.DB,
        "masked": "sk-…5678",
        "base_url": None,
        "status": "ok",
        "editable": True,
    }
    base.update(kw)
    return ProviderStatus(**base)


class FakeVerifier(PasswordVerifier):
    def __init__(self) -> None:  # no session needed
        pass

    async def verify(self, user_id: uuid.UUID, password: str) -> None:
        if password != "correct-horse-battery":
            raise HTTPException(403, "Password confirmation failed")


@pytest.fixture
def svc() -> AsyncMock:
    mock = AsyncMock(spec=CredentialService)
    mock.list.return_value = [_status()]
    mock.upsert.return_value = _status()
    mock.resolve.return_value = ResolvedCredential(SECRET, None, CredentialSource.DB, 1)
    return mock


@pytest.fixture
def client(test_app: Any, svc: AsyncMock) -> httpx.AsyncClient:
    test_app.dependency_overrides[get_current_admin] = lambda: ADMIN
    test_app.dependency_overrides[get_current_user] = lambda: ADMIN
    test_app.dependency_overrides[get_credential_service] = lambda: svc
    test_app.dependency_overrides[get_password_verifier] = FakeVerifier
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    )


async def test_non_admin_forbidden(test_app: Any) -> None:
    def deny() -> None:
        raise HTTPException(403, "Admin access required")

    test_app.dependency_overrides[get_current_admin] = deny
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as c:
        assert (await c.get("/api/v1/providers")).status_code == 403  # noqa: PLR2004


async def test_list(client: httpx.AsyncClient) -> None:
    resp = await client.get("/api/v1/providers")
    assert resp.status_code == 200  # noqa: PLR2004
    assert resp.json()[0]["masked"] == "sk-…5678"


async def test_put_requires_current_password(
    client: httpx.AsyncClient, svc: AsyncMock
) -> None:
    resp = await client.put("/api/v1/providers/openai", json={"api_key": SECRET})
    assert resp.status_code == 422  # noqa: PLR2004
    svc.upsert.assert_not_called()


async def test_put_wrong_password_403(
    client: httpx.AsyncClient, svc: AsyncMock
) -> None:
    resp = await client.put(
        "/api/v1/providers/openai",
        json={"api_key": SECRET, "current_password": "wrong-password-xx"},
    )
    assert resp.status_code == 403  # noqa: PLR2004
    assert resp.json()["detail"] == "Password confirmation failed"
    svc.upsert.assert_not_called()


async def test_put_ok(client: httpx.AsyncClient, svc: AsyncMock) -> None:
    resp = await client.put(
        "/api/v1/providers/openai",
        json={"api_key": SECRET, "current_password": "correct-horse-battery"},
    )
    assert resp.status_code == 200  # noqa: PLR2004
    kwargs = svc.upsert.call_args.kwargs
    assert kwargs["api_key"] == SECRET
    assert kwargs["actor_id"] == ADMIN.id
    assert SECRET not in resp.text


async def test_delete_password_rules(client: httpx.AsyncClient, svc: AsyncMock) -> None:
    url = "/api/v1/providers/openai"
    assert (await client.request("DELETE", url, json={})).status_code == 422  # noqa: PLR2004
    wrong = await client.request(
        "DELETE", url, json={"current_password": "nope-nope-nope"}
    )
    assert wrong.status_code == 403  # noqa: PLR2004
    svc.delete.assert_not_called()
    ok = await client.request(
        "DELETE", url, json={"current_password": "correct-horse-battery"}
    )
    assert ok.status_code == 204  # noqa: PLR2004
    svc.delete.assert_awaited_once()


async def test_test_connection_uses_submitted_key(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[dict[str, Any]] = []

    async def fake_check(provider: str, **kw: Any) -> Any:
        from src.schemas.provider import ProviderTestResult  # noqa: PLC0415

        calls.append({"provider": provider, **kw})
        return ProviderTestResult(ok=True)

    monkeypatch.setattr("src.api.routes.providers.check", fake_check)
    resp = await client.post(
        "/api/v1/providers/openai/test", json={"api_key": "sk-new-key"}
    )
    assert resp.json() == {"ok": True, "error": None}
    assert calls[0]["api_key"] == "sk-new-key"


async def test_test_connection_falls_back_to_stored(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[dict[str, Any]] = []

    async def fake_check(provider: str, **kw: Any) -> Any:
        from src.schemas.provider import ProviderTestResult  # noqa: PLC0415

        calls.append(kw)
        return ProviderTestResult(ok=True)

    monkeypatch.setattr("src.api.routes.providers.check", fake_check)
    resp = await client.post("/api/v1/providers/openai/test", json={})
    assert resp.status_code == 200  # noqa: PLR2004
    assert calls[0]["api_key"] == SECRET
    assert SECRET not in resp.text


async def test_no_provider_response_contains_key(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def fake_check(provider: str, **kw: Any) -> Any:
        from src.schemas.provider import ProviderTestResult  # noqa: PLC0415

        return ProviderTestResult(ok=False, error="Invalid API key")

    monkeypatch.setattr("src.api.routes.providers.check", fake_check)
    body = {"api_key": SECRET, "current_password": "correct-horse-battery"}
    responses = [
        await client.get("/api/v1/providers"),
        await client.put("/api/v1/providers/openai", json=body),
        await client.post("/api/v1/providers/openai/test", json=body),
        await client.request(
            "DELETE", "/api/v1/providers/openai", json={"current_password": "x" * 12}
        ),
    ]
    for resp in responses:
        assert SECRET not in resp.text


async def test_validation_error_does_not_echo_the_key(
    client: httpx.AsyncClient,
) -> None:
    """A 422 must not return the submitted body (FastAPI includes `input`)."""
    resp = await client.put("/api/v1/providers/openai", json={"api_key": SECRET})
    assert resp.status_code == 422  # noqa: PLR2004
    assert SECRET not in resp.text
    assert resp.json()["detail"][0]["loc"] == ["body", "current_password"]
