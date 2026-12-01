# backend/tests/test_user_service.py
import uuid
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException, status
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from src.core.locks import FIRST_ADMIN_LOCK_ID
from src.models.app_settings import AppSettings
from src.schemas.user import UserCreate, UserUpdate
from src.services.user_service import UserService

# ── Helpers ──────────────────────────────────────────────────────────────────


def _make_refresh_side_effect(mock_session: AsyncMock) -> None:
    """Wire session.refresh to populate server-default timestamps on the ORM obj."""

    async def do_refresh(obj):
        if not getattr(obj, "created_at", None):
            obj.created_at = datetime.now(UTC)
        if not getattr(obj, "updated_at", None):
            obj.updated_at = datetime.now(UTC)

    mock_session.refresh.side_effect = do_refresh


def _make_execute_result(rows: list) -> MagicMock:
    """Return a mock that mimics AsyncSession.execute() returning rows."""
    result = MagicMock()
    scalars_mock = MagicMock()
    scalars_mock.all.return_value = rows
    result.scalars.return_value = scalars_mock
    # scalar_one_or_none returns the first element or None
    result.scalar_one_or_none.return_value = rows[0] if rows else None
    return result


# ── register ──────────────────────────────────────────────────────────────────


def _scalar(value: object) -> MagicMock:
    result = MagicMock()
    result.scalar_one.return_value = value
    result.first.return_value = value
    return result


def _wire_register(
    mock_session: AsyncMock, *, users: int, admin_exists: bool = False
) -> list[str]:
    """Answer the lock, the user count and the admin check; record SQL order."""
    _make_refresh_side_effect(mock_session)
    executed: list[str] = []

    async def execute(stmt, *args, **kwargs):
        sql = str(stmt).lower()
        executed.append(sql)
        if "pg_advisory_xact_lock" in sql:
            return _scalar(None)
        if "count(" in sql:
            return _scalar(users)
        return _scalar(("id",) if admin_exists else None)

    mock_session.execute.side_effect = execute
    mock_session.get.return_value = AppSettings(  # type: ignore[call-arg]
        onboarding_status="pending", onboarding_step="account"
    )
    return executed


_DATA = UserCreate(
    name="Alice", email="alice@example.com", password="secure-passphrase"
)


async def test_first_registration_is_admin_and_locks_before_counting(mock_session):
    executed = _wire_register(mock_session, users=0)
    result = await UserService(mock_session).register(_DATA)
    assert result.is_admin is True
    lock = next(i for i, s in enumerate(executed) if "pg_advisory_xact_lock" in s)
    count = next(i for i, s in enumerate(executed) if "count(" in s)
    assert lock < count
    assert str(FIRST_ADMIN_LOCK_ID) in executed[lock] or "lock" in executed[lock]
    added = mock_session.add.call_args[0][0]
    assert added.password_hash.startswith("$2b$")
    mock_session.commit.assert_awaited_once()


async def test_first_registration_moves_onboarding_to_providers(mock_session):
    _wire_register(mock_session, users=0)
    await UserService(mock_session).register(_DATA)
    row = mock_session.get.return_value
    assert (row.onboarding_status, row.onboarding_step) == ("in_progress", "providers")


async def test_second_registration_is_regular_user(mock_session):
    _wire_register(mock_session, users=1)
    result = await UserService(mock_session).register(_DATA)
    assert result.is_admin is False
    assert mock_session.get.return_value.onboarding_status == "pending"


async def test_as_admin_when_admin_exists_409(mock_session):
    _wire_register(mock_session, users=3, admin_exists=True)
    with pytest.raises(HTTPException) as exc:
        await UserService(mock_session).register(_DATA, as_admin=True)
    assert exc.value.status_code == status.HTTP_409_CONFLICT
    assert exc.value.detail == "An admin already exists"
    mock_session.add.assert_not_called()


async def test_as_admin_creates_admin_when_none_exists(mock_session):
    _wire_register(mock_session, users=2, admin_exists=False)
    result = await UserService(mock_session).register(_DATA, as_admin=True)
    assert result.is_admin is True


async def test_register_duplicate_email_raises_409(mock_session):
    _wire_register(mock_session, users=1)
    mock_session.commit.side_effect = IntegrityError(
        statement=None, params=None, orig=Exception("duplicate key")
    )
    with pytest.raises(HTTPException) as exc_info:
        await UserService(mock_session).register(_DATA)
    assert exc_info.value.status_code == status.HTTP_409_CONFLICT
    mock_session.rollback.assert_awaited_once()


def test_create_user_short_password_raises_validation_error():
    with pytest.raises(ValidationError):
        UserCreate(name="Carol", email="carol@example.com", password="short")


# ── get_user ──────────────────────────────────────────────────────────────────


async def test_get_user_found(mock_session, user_factory):
    user = user_factory(email="dave@example.com", name="Dave")
    mock_session.execute.return_value = _make_execute_result([user])
    service = UserService(mock_session)

    result = await service.get_user(user.id)

    assert result.email == "dave@example.com"
    assert result.name == "Dave"
    assert result.id == user.id


async def test_get_user_not_found_raises_404(mock_session):
    mock_session.execute.return_value = _make_execute_result([])
    service = UserService(mock_session)

    with pytest.raises(HTTPException) as exc_info:
        await service.get_user(uuid.uuid4())

    assert exc_info.value.status_code == status.HTTP_404_NOT_FOUND


# ── get_user_by_email ─────────────────────────────────────────────────────────


async def test_get_user_by_email_found(mock_session, user_factory):
    user = user_factory(email="eve@example.com")
    mock_session.execute.return_value = _make_execute_result([user])
    service = UserService(mock_session)

    result = await service.get_user_by_email("eve@example.com")

    assert result is user
    assert hasattr(result, "password_hash")


async def test_get_user_by_email_not_found(mock_session):
    mock_session.execute.return_value = _make_execute_result([])
    service = UserService(mock_session)

    result = await service.get_user_by_email("nobody@example.com")

    assert result is None


# ── list_users ────────────────────────────────────────────────────────────────


async def test_list_users_returns_user_read_list(mock_session, user_factory):
    users = [
        user_factory(email="f@example.com", name="Frank"),
        user_factory(email="g@example.com", name="Grace"),
    ]
    mock_session.execute.return_value = _make_execute_result(users)
    service = UserService(mock_session)

    result = await service.list_users()

    expected_count = 2
    assert len(result) == expected_count
    emails = {r.email for r in result}
    assert emails == {"f@example.com", "g@example.com"}


async def test_list_users_execute_called_once(mock_session, user_factory):
    mock_session.execute.return_value = _make_execute_result([])
    service = UserService(mock_session)

    await service.list_users(skip=5, limit=10)

    mock_session.execute.assert_awaited_once()


# ── update_user ───────────────────────────────────────────────────────────────


async def test_update_user_name_only(mock_session, user_factory):
    user = user_factory(name="Original", email="h@example.com")
    mock_session.execute.return_value = _make_execute_result([user])
    _make_refresh_side_effect(mock_session)
    service = UserService(mock_session)

    data = UserUpdate(name="Updated")
    result = await service.update_user(user.id, data)

    assert result.name == "Updated"
    assert result.email == "h@example.com"


async def test_update_user_email_only(mock_session, user_factory):
    user = user_factory(name="Ivan", email="old@example.com")
    mock_session.execute.return_value = _make_execute_result([user])
    _make_refresh_side_effect(mock_session)
    service = UserService(mock_session)

    data = UserUpdate(email="new@example.com")
    result = await service.update_user(user.id, data)

    assert result.email == "new@example.com"
    assert result.name == "Ivan"


async def test_update_user_not_found_raises_404(mock_session):
    mock_session.execute.return_value = _make_execute_result([])
    service = UserService(mock_session)

    with pytest.raises(HTTPException) as exc_info:
        await service.update_user(uuid.uuid4(), UserUpdate(name="X"))

    assert exc_info.value.status_code == status.HTTP_404_NOT_FOUND


async def test_update_user_duplicate_email_raises_409(mock_session, user_factory):
    user = user_factory(email="j@example.com")
    mock_session.execute.return_value = _make_execute_result([user])
    mock_session.commit.side_effect = IntegrityError(
        statement=None, params=None, orig=Exception("duplicate key")
    )
    service = UserService(mock_session)

    with pytest.raises(HTTPException) as exc_info:
        await service.update_user(user.id, UserUpdate(email="taken@example.com"))

    assert exc_info.value.status_code == status.HTTP_409_CONFLICT
    mock_session.rollback.assert_awaited_once()


# ── set_user_active ───────────────────────────────────────────────────────────


async def test_set_user_active_true(mock_session, user_factory):
    user = user_factory(is_active=False)
    mock_session.execute.return_value = _make_execute_result([user])
    _make_refresh_side_effect(mock_session)
    service = UserService(mock_session)

    result = await service.set_user_active(user.id, True)

    assert result.is_active is True
    mock_session.commit.assert_awaited_once()


async def test_set_user_active_false(mock_session, user_factory):
    user = user_factory(is_active=True)
    mock_session.execute.return_value = _make_execute_result([user])
    _make_refresh_side_effect(mock_session)
    service = UserService(mock_session)

    result = await service.set_user_active(user.id, False)

    assert result.is_active is False


async def test_set_user_active_not_found_raises_404(mock_session):
    mock_session.execute.return_value = _make_execute_result([])
    service = UserService(mock_session)

    with pytest.raises(HTTPException) as exc_info:
        await service.set_user_active(uuid.uuid4(), True)

    assert exc_info.value.status_code == status.HTTP_404_NOT_FOUND


# ── delete_user ───────────────────────────────────────────────────────────────


async def test_delete_user_success(mock_session, user_factory):
    user = user_factory(email="k@example.com")
    mock_session.execute.return_value = _make_execute_result([user])
    service = UserService(mock_session)

    await service.delete_user(user.id)

    mock_session.delete.assert_awaited_once_with(user)
    mock_session.commit.assert_awaited_once()


async def test_delete_user_not_found_raises_404(mock_session):
    mock_session.execute.return_value = _make_execute_result([])
    service = UserService(mock_session)

    with pytest.raises(HTTPException) as exc_info:
        await service.delete_user(uuid.uuid4())

    assert exc_info.value.status_code == status.HTTP_404_NOT_FOUND


# ── last-admin guard (set_role / deactivate / delete) ────────────────────────


def _wire_guard(mock_session, user, other_admins: int) -> list[str]:  # type: ignore[no-untyped-def]
    executed: list[str] = []

    async def execute(stmt, *args, **kwargs):  # type: ignore[no-untyped-def]
        sql = str(stmt).lower()
        executed.append(sql)
        if "pg_advisory_xact_lock" in sql:
            return _scalar(None)
        if "count(" in sql:
            return _scalar(other_admins)
        return _make_execute_result([user])

    mock_session.execute.side_effect = execute
    _make_refresh_side_effect(mock_session)
    return executed


LAST_ADMIN = "At least one admin is required"


async def test_demote_last_admin_409(mock_session, user_factory):
    admin = user_factory(is_admin=True)
    executed = _wire_guard(mock_session, admin, other_admins=0)
    with pytest.raises(HTTPException) as exc:
        await UserService(mock_session).set_role(admin.id, is_admin=False)
    assert exc.value.status_code == status.HTTP_409_CONFLICT
    assert exc.value.detail == LAST_ADMIN
    assert admin.is_admin is True
    assert any("pg_advisory_xact_lock" in s for s in executed)
    mock_session.commit.assert_not_awaited()


async def test_self_demote_with_another_admin_ok(mock_session, user_factory):
    admin = user_factory(is_admin=True)
    _wire_guard(mock_session, admin, other_admins=1)
    result = await UserService(mock_session).set_role(admin.id, is_admin=False)
    assert result.is_admin is False


async def test_promote_skips_guard(mock_session, user_factory):
    user = user_factory(is_admin=False)
    executed = _wire_guard(mock_session, user, other_admins=0)
    result = await UserService(mock_session).set_role(user.id, is_admin=True)
    assert result.is_admin is True
    assert not any("count(" in s for s in executed)


async def test_deactivate_last_admin_409(mock_session, user_factory):
    admin = user_factory(is_admin=True)
    _wire_guard(mock_session, admin, other_admins=0)
    with pytest.raises(HTTPException) as exc:
        await UserService(mock_session).set_user_active(admin.id, False)
    assert exc.value.detail == LAST_ADMIN
    assert admin.is_active is True


async def test_delete_last_admin_409(mock_session, user_factory):
    admin = user_factory(is_admin=True)
    _wire_guard(mock_session, admin, other_admins=0)
    with pytest.raises(HTTPException) as exc:
        await UserService(mock_session).delete_user(admin.id)
    assert exc.value.detail == LAST_ADMIN
    mock_session.delete.assert_not_awaited()


async def test_deactivating_inactive_admin_skips_guard(mock_session, user_factory):
    admin = user_factory(is_admin=True, is_active=False)
    executed = _wire_guard(mock_session, admin, other_admins=0)
    await UserService(mock_session).set_user_active(admin.id, False)
    assert not any("count(" in s for s in executed)
