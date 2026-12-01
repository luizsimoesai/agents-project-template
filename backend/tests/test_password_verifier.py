"""PasswordVerifier: re-checks the caller's password for sensitive actions."""

import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from src.api.deps import PasswordVerifier
from tests.conftest import _PLAIN_PASSWORD


def _session_returning(user: object) -> AsyncMock:
    result = MagicMock()
    result.scalar_one_or_none.return_value = user
    session = AsyncMock()
    session.execute.return_value = result
    return session


async def test_right_password_passes(user_factory) -> None:  # type: ignore[no-untyped-def]
    user = user_factory()
    await PasswordVerifier(_session_returning(user)).verify(user.id, _PLAIN_PASSWORD)


async def test_wrong_password_403(user_factory) -> None:  # type: ignore[no-untyped-def]
    user = user_factory()
    with pytest.raises(HTTPException) as exc:
        await PasswordVerifier(_session_returning(user)).verify(
            user.id, "wrong-password-1"
        )
    assert exc.value.status_code == 403  # noqa: PLR2004
    assert exc.value.detail == "Password confirmation failed"


async def test_missing_user_403() -> None:
    with pytest.raises(HTTPException) as exc:
        await PasswordVerifier(_session_returning(None)).verify(uuid.uuid4(), "x" * 12)
    assert exc.value.status_code == 403  # noqa: PLR2004
