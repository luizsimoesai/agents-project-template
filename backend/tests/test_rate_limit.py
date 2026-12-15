"""The per-IP limits must keep answering 429 after a FastAPI/Starlette upgrade.

conftest.py turns the limiter off for every other test. Requests go through
the whole app (middleware and exception handlers included), behind the same
proxy-headers wrapper uvicorn applies in production, because that is where an
upgrade can silently disable slowapi.
"""

from collections.abc import AsyncIterator
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from src.core.rate_limit import limiter
from src.services.auth_service import AuthService, get_auth_service
from src.services.user_service import UserService, get_user_service

_PASSWORD = "correct-horse-battery"
_LOGIN = {"email": "a@example.com", "password": _PASSWORD}
_REGISTER = {"name": "A", **_LOGIN}
_REFUSED = 401
_LIMITED = 429


@pytest.fixture
async def client(test_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    auth = AsyncMock(spec=AuthService)
    users = AsyncMock(spec=UserService)
    refused = HTTPException(status_code=_REFUSED, detail="nope")
    auth.login.side_effect = refused
    auth.refresh.side_effect = refused
    users.register.side_effect = refused
    test_app.dependency_overrides[get_auth_service] = lambda: auth
    test_app.dependency_overrides[get_user_service] = lambda: users

    limiter.reset()
    limiter.enabled = True
    app = ProxyHeadersMiddleware(test_app, trusted_hosts="*")  # type: ignore[arg-type]
    transport = httpx.ASGITransport(app=app)  # type: ignore[arg-type]
    try:
        async with httpx.AsyncClient(
            transport=transport, base_url="http://test"
        ) as http:
            yield http
    finally:
        limiter.enabled = False
        limiter.reset()


async def _post(
    client: httpx.AsyncClient, path: str, body: dict[str, str], ip: str = "203.0.113.1"
) -> httpx.Response:
    return await client.post(
        f"/api/v1/auth/{path}",
        json=body,
        headers={"X-Forwarded-For": ip},
        cookies={"refresh_token": "any"},
    )


@pytest.mark.parametrize(
    ("path", "body", "allowed"),
    [("login", _LOGIN, 5), ("register", _REGISTER, 3), ("refresh", {}, 10)],
)
async def test_requests_over_the_limit_get_429(
    client: httpx.AsyncClient, path: str, body: dict[str, str], allowed: int
) -> None:
    codes = [(await _post(client, path, body)).status_code for _ in range(allowed)]
    assert codes == [_REFUSED] * allowed

    blocked = await _post(client, path, body)
    assert blocked.status_code == _LIMITED
    assert blocked.json() == {"detail": f"Rate limit exceeded: {allowed} per 1 minute"}


async def test_each_client_ip_has_its_own_quota(client: httpx.AsyncClient) -> None:
    for _ in range(6):
        last = await _post(client, "login", _LOGIN, ip="203.0.113.1")
    assert last.status_code == _LIMITED

    other = await _post(client, "login", _LOGIN, ip="203.0.113.2")
    assert other.status_code == _REFUSED
