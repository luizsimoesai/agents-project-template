"""SetupService: onboarding state, transitions, and a status that leaks nothing."""

from typing import Any

import pytest
from fastapi import HTTPException

from src.models.app_settings import AppSettings
from src.schemas.setup import SetupStatus
from src.services.setup_service import SetupService


class _Result:
    def __init__(self, value: Any) -> None:
        self._value = value

    def scalar_one(self) -> Any:
        return self._value

    def first(self) -> Any:
        return self._value


class FakeSession:
    def __init__(self, users: int = 0, has_models: bool = False, **row: str) -> None:
        self.users = users
        self.has_models = has_models
        self.row = AppSettings(  # type: ignore[call-arg]
            onboarding_status=row.get("status", "pending"),
            onboarding_step=row.get("step", "account"),
        )
        self.commits = 0

    async def get(self, _model: type, _key: int) -> AppSettings:
        return self.row

    async def execute(self, stmt: object) -> _Result:
        sql = str(stmt).lower()
        if "count(" in sql:
            return _Result(self.users)
        return _Result(("id",) if self.has_models else None)

    async def commit(self) -> None:
        self.commits += 1


async def test_status_has_exactly_four_keys() -> None:
    status = await SetupService(FakeSession()).get_status()  # type: ignore[arg-type]
    assert set(status.model_dump()) == {
        "needs_admin",
        "onboarding_status",
        "onboarding_step",
        "has_models",
    }


def test_status_schema_forbids_extra_fields() -> None:
    with pytest.raises(ValueError, match="Extra inputs"):
        SetupStatus(
            needs_admin=True,
            onboarding_status="pending",
            onboarding_step="account",
            has_models=False,
            email="leak@example.com",  # type: ignore[call-arg]
        )


@pytest.mark.parametrize(("users", "needs_admin"), [(0, True), (1, False), (5, False)])
async def test_needs_admin_iff_no_users(users: int, needs_admin: bool) -> None:
    session = FakeSession(users=users, status="in_progress", step="providers")
    status = await SetupService(session).get_status()  # type: ignore[arg-type]
    assert status.needs_admin is needs_admin


async def test_has_models() -> None:
    session = FakeSession(has_models=True)
    assert (await SetupService(session).get_status()).has_models is True  # type: ignore[arg-type]


async def test_mark_admin_created_moves_to_providers_without_commit() -> None:
    session = FakeSession()
    await SetupService(session).mark_admin_created()  # type: ignore[arg-type]
    assert (session.row.onboarding_status, session.row.onboarding_step) == (
        "in_progress",
        "providers",
    )
    assert session.commits == 0


@pytest.mark.parametrize(
    ("current", "target", "step"),
    [
        ("in_progress", "in_progress", "models"),
        ("in_progress", "skipped", "models"),
        ("skipped", "in_progress", "models"),
        ("in_progress", "done", "summary"),
    ],
)
async def test_allowed_transitions(current: str, target: str, step: str) -> None:
    session = FakeSession(users=1, status=current, step="providers")
    status = await SetupService(session).set_progress(target, step)  # type: ignore[arg-type]
    assert (status.onboarding_status, status.onboarding_step) == (target, step)
    assert session.commits == 1


@pytest.mark.parametrize(
    ("current", "target"),
    [
        ("done", "in_progress"),
        ("done", "skipped"),
        ("pending", "skipped"),
        ("pending", "in_progress"),
        ("skipped", "done"),
        ("in_progress", "pending"),
    ],
)
async def test_rejected_transitions(current: str, target: str) -> None:
    session = FakeSession(users=1, status=current)
    with pytest.raises(HTTPException) as exc:
        await SetupService(session).set_progress(target, "models")  # type: ignore[arg-type]
    assert exc.value.status_code == 409  # noqa: PLR2004
    assert exc.value.detail == "Invalid onboarding transition"
    assert session.commits == 0
