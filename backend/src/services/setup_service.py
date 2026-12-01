"""Browser onboarding state (``app_settings`` singleton)."""

from aegra_api.core.orm import get_session
from fastapi import Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.app_settings import AppSettings
from src.models.llm_model import LLMModel
from src.models.user import User
from src.schemas.setup import OnboardingStatus, OnboardingStep, SetupStatus

_ALLOWED: frozenset[tuple[str, str]] = frozenset(
    {
        ("in_progress", "in_progress"),
        ("in_progress", "skipped"),
        ("skipped", "in_progress"),
        ("in_progress", "done"),
    }
)


class SetupService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def _row(self) -> AppSettings:
        row = await self.session.get(AppSettings, 1)
        if row is None:  # pragma: no cover — the migration always inserts it
            row = AppSettings(onboarding_status="pending", onboarding_step="account")  # type: ignore[call-arg]
            self.session.add(row)
        return row

    async def _status_for(self, row: AppSettings) -> SetupStatus:
        users = (
            await self.session.execute(select(func.count()).select_from(User))
        ).scalar_one()
        has_models = (
            await self.session.execute(
                select(LLMModel.id).where(LLMModel.is_active.is_(True)).limit(1)
            )
        ).first() is not None
        return SetupStatus(
            needs_admin=users == 0,
            onboarding_status=row.onboarding_status,
            onboarding_step=row.onboarding_step,
            has_models=has_models,
        )

    async def get_status(self) -> SetupStatus:
        return await self._status_for(await self._row())

    async def set_progress(
        self, new_status: OnboardingStatus, step: OnboardingStep
    ) -> SetupStatus:
        row = await self._row()
        if (row.onboarding_status, new_status) not in _ALLOWED:
            raise HTTPException(
                status.HTTP_409_CONFLICT, "Invalid onboarding transition"
            )
        row.onboarding_status = new_status
        row.onboarding_step = step
        await self.session.commit()
        return await self._status_for(row)

    async def mark_admin_created(self) -> None:
        """Called inside the first-admin registration transaction (no commit).

        Only moves a ``pending`` onboarding forward; an install that already
        finished (or skipped) setup keeps its state.
        """
        row = await self._row()
        if row.onboarding_status != "pending":
            return
        row.onboarding_status = "in_progress"
        row.onboarding_step = "providers"


def get_setup_service(session: AsyncSession = Depends(get_session)) -> SetupService:
    return SetupService(session)
