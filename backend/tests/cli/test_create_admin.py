"""create-admin CLI: the only insert path is UserService.register(as_admin=True)."""

import uuid
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from src.cli import create_admin
from src.schemas.user import UserRead

PASSWORD = "correct-horse-battery"


def _factory(admin_exists: bool) -> Any:
    session = AsyncMock()
    result = MagicMock()
    result.first.return_value = ("id",) if admin_exists else None
    session.execute.return_value = result

    class _Ctx:
        async def __aenter__(self) -> AsyncMock:
            return session

        async def __aexit__(self, *_: object) -> None:
            return None

    return lambda: _Ctx()


def _user(email: str) -> UserRead:
    return UserRead(
        id=uuid.uuid4(),
        name="Admin",
        email=email,
        is_admin=True,
        is_active=True,
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
    )


async def test_creates_admin_via_register(capsys: pytest.CaptureFixture[str]) -> None:
    with patch.object(
        create_admin.UserService, "register", AsyncMock(return_value=_user("a@b.co"))
    ) as reg:
        code = await create_admin.run(
            "a@b.co", PASSWORD, None, session_factory=_factory(False)
        )
    assert code == 0
    assert reg.await_args.kwargs == {"as_admin": True}
    out = capsys.readouterr()
    assert "Created admin a@b.co." in out.out
    assert PASSWORD not in out.out + out.err


async def test_existing_admin_is_noop(capsys: pytest.CaptureFixture[str]) -> None:
    with patch.object(create_admin.UserService, "register", AsyncMock()) as reg:
        code = await create_admin.run(
            "a@b.co", PASSWORD, None, session_factory=_factory(True)
        )
    assert code == 0
    reg.assert_not_called()
    assert "Admin already exists. Nothing to do." in capsys.readouterr().out


async def test_race_with_another_admin_is_noop(
    capsys: pytest.CaptureFixture[str],
) -> None:
    exc = HTTPException(409, "An admin already exists")
    with patch.object(create_admin.UserService, "register", AsyncMock(side_effect=exc)):
        code = await create_admin.run(
            "a@b.co", PASSWORD, None, session_factory=_factory(False)
        )
    assert code == 0
    assert "Admin already exists" in capsys.readouterr().out


async def test_duplicate_email_exit_1(capsys: pytest.CaptureFixture[str]) -> None:
    exc = HTTPException(409, "A user with this email already exists")
    with patch.object(create_admin.UserService, "register", AsyncMock(side_effect=exc)):
        code = await create_admin.run(
            "a@b.co", PASSWORD, None, session_factory=_factory(False)
        )
    assert code == 1
    assert "A user with this email already exists" in capsys.readouterr().err


async def test_short_password_exit_2(capsys: pytest.CaptureFixture[str]) -> None:
    with patch.object(create_admin.UserService, "register", AsyncMock()) as reg:
        code = await create_admin.run(
            "a@b.co", "short", None, session_factory=_factory(False)
        )
    assert code == 2  # noqa: PLR2004
    reg.assert_not_called()
    out = capsys.readouterr()
    assert "Password must be at least 12 characters" in out.err
    assert "short" not in out.out


def test_missing_input_exit_2(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    for var in ("ADMIN_EMAIL", "ADMIN_PASSWORD", "ADMIN_NAME"):
        monkeypatch.delenv(var, raising=False)
    assert create_admin.main([]) == 2  # noqa: PLR2004
    assert (
        "Set ADMIN_EMAIL and ADMIN_PASSWORD (or pass --email/--password)."
        in capsys.readouterr().err
    )


def test_main_reads_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ADMIN_EMAIL", "env@b.co")
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    monkeypatch.setenv("ADMIN_NAME", "")
    seen: dict[str, Any] = {}

    async def fake_run(email: str, password: str, name: str | None, **_: Any) -> int:
        seen.update(email=email, password=password, name=name)
        return 0

    monkeypatch.setattr(create_admin, "run", fake_run)
    monkeypatch.setattr(create_admin, "_default_session_factory", lambda: None)
    assert create_admin.main([]) == 0
    assert seen == {"email": "env@b.co", "password": PASSWORD, "name": None}
