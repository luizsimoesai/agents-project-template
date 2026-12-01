"""PATCH /api/v1/users/{id}/role: password-confirmed, admin only."""

import uuid
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import HTTPException

from src.api.deps import PasswordVerifier, get_password_verifier
from src.core.security import get_current_admin, get_current_user
from src.schemas.user import UserRead
from src.services.user_service import UserService, get_user_service

ADMIN = UserRead(
    id=uuid.uuid4(),
    name="Admin",
    email="admin@example.com",
    is_admin=True,
    is_active=True,
    created_at=datetime(2026, 1, 1, tzinfo=UTC),
)
TARGET = uuid.uuid4()


class FakeVerifier(PasswordVerifier):
    def __init__(self) -> None:
        pass

    async def verify(self, user_id: uuid.UUID, password: str) -> None:
        if password != "correct-horse-battery":
            raise HTTPException(403, "Password confirmation failed")


@pytest.fixture
def svc() -> AsyncMock:
    mock = AsyncMock(spec=UserService)
    mock.set_role.return_value = ADMIN.model_copy(update={"id": TARGET})
    return mock


@pytest.fixture
def client(test_app: Any, svc: AsyncMock) -> httpx.AsyncClient:
    test_app.dependency_overrides[get_current_admin] = lambda: ADMIN
    test_app.dependency_overrides[get_current_user] = lambda: ADMIN
    test_app.dependency_overrides[get_user_service] = lambda: svc
    test_app.dependency_overrides[get_password_verifier] = FakeVerifier
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://t"
    )


URL = f"/api/v1/users/{TARGET}/role"


async def test_missing_password_422(client: httpx.AsyncClient, svc: AsyncMock) -> None:
    assert (await client.patch(URL, json={"is_admin": True})).status_code == 422  # noqa: PLR2004
    svc.set_role.assert_not_called()


async def test_wrong_password_403(client: httpx.AsyncClient, svc: AsyncMock) -> None:
    resp = await client.patch(
        URL, json={"is_admin": True, "current_password": "wrong-password-1"}
    )
    assert resp.status_code == 403  # noqa: PLR2004
    svc.set_role.assert_not_called()


async def test_right_password_200(client: httpx.AsyncClient, svc: AsyncMock) -> None:
    resp = await client.patch(
        URL, json={"is_admin": True, "current_password": "correct-horse-battery"}
    )
    assert resp.status_code == 200  # noqa: PLR2004
    svc.set_role.assert_awaited_once_with(TARGET, is_admin=True)


async def test_non_admin_403(test_app: Any) -> None:
    def deny() -> None:
        raise HTTPException(403, "Admin access required")

    test_app.dependency_overrides[get_current_admin] = deny
    test_app.dependency_overrides[get_current_user] = lambda: ADMIN
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://t"
    ) as c:
        resp = await c.patch(
            URL, json={"is_admin": True, "current_password": "correct-horse-battery"}
        )
    assert resp.status_code == 403  # noqa: PLR2004
