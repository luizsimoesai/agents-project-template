import uuid
from collections import Counter

from aegra_api.core.orm import Assistant, get_session
from fastapi import Depends, HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.settings import Settings
from src.core.settings import settings as default_settings
from src.core.url_guard import UnsafeURLError, guard_model_url
from src.models.llm_model import LLMModel
from src.schemas.llm_model import ModelCreate, ModelRead, ModelUpdate
from src.schemas.model_retirement import RetiringModelUsage
from src.schemas.setup import CatalogEntryIn
from src.services.model_retirement import canonical_id, find_retirement


def _guard(url: str | None, settings: Settings) -> None:
    try:
        guard_model_url(url, settings)
    except UnsafeURLError as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(err)
        ) from err


class ModelService:
    def __init__(
        self, session: AsyncSession, *, settings: Settings = default_settings
    ) -> None:
        self.session = session
        self._settings = settings

    async def _fetch_model(self, model_id: uuid.UUID) -> LLMModel:
        result = await self.session.execute(
            select(LLMModel).where(LLMModel.id == model_id)
        )
        m = result.scalar_one_or_none()
        if m is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Model not found",
            )
        return m

    async def _set_default(self, model_id: uuid.UUID) -> ModelRead:
        """Clear is_default on all models, then set it on the given model.

        Both UPDATEs run in the session's autobegun transaction and are
        committed together — if the second statement raises, the first is
        never committed and the system stays consistent. We deliberately
        DON'T open ``async with session.begin()`` here: callers may have
        already touched the session (e.g. ``refresh()`` after ``commit()``),
        which autobegins a transaction; opening a nested one raises
        ``InvalidRequestError: A transaction is already begun on this Session``.
        """
        await self.session.execute(update(LLMModel).values(is_default=False))
        await self.session.execute(
            update(LLMModel).where(LLMModel.id == model_id).values(is_default=True)
        )
        await self.session.commit()
        read = await self.get_model(model_id)
        # The UPDATE sets is_default=True in the DB; reflect this in the returned
        # schema even if the ORM object is still cached in the session.
        return read.model_copy(update={"is_default": True})

    async def create_model(self, data: ModelCreate) -> ModelRead:
        _guard(data.base_url, self._settings)
        m = LLMModel(  # type: ignore[call-arg]
            display_name=data.display_name,
            model_id=data.model_id,
            provider=data.provider,
            description=data.description,
            base_url=data.base_url,
            context_window=data.context_window,
            is_active=data.is_active,
            is_default=False,
        )
        self.session.add(m)
        try:
            await self.session.commit()
            await self.session.refresh(m)
        except IntegrityError as err:
            await self.session.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A model with this model_id already exists",
            ) from err
        if data.is_default:
            return await self._set_default(m.id)
        return ModelRead.model_validate(m)

    async def get_model(self, model_id: uuid.UUID) -> ModelRead:
        return ModelRead.model_validate(await self._fetch_model(model_id))

    async def list_active_models(self) -> list[ModelRead]:
        result = await self.session.execute(
            select(LLMModel).where(LLMModel.is_active.is_(True))
        )
        return [ModelRead.model_validate(m) for m in result.scalars().all()]

    async def list_all_models(self) -> list[ModelRead]:
        result = await self.session.execute(select(LLMModel))
        return [ModelRead.model_validate(m) for m in result.scalars().all()]

    async def retiring_model_usage(self) -> list[RetiringModelUsage]:
        """Assistants of every user whose model has an announced shutdown.

        Counts only: an admin must not see other people's assistants here.
        """
        model = func.jsonb_extract_path_text(Assistant.context, "model")
        rows = await self.session.execute(
            select(model, func.count()).where(model.is_not(None)).group_by(model)
        )
        # Served from a custom base_url: that server has its own schedule.
        elsewhere = await self.session.execute(
            select(LLMModel.model_id).where(LLMModel.base_url.is_not(None))
        )
        skip = {canonical_id(model_id) for (model_id,) in elsewhere.all()}
        counts: Counter[str] = Counter()
        for model_id, assistants in rows.all():
            counts[canonical_id(model_id)] += assistants
        return [
            RetiringModelUsage(
                model_id=model_id, assistants=assistants, retirement=retirement
            )
            for model_id, assistants in sorted(counts.items())
            if model_id not in skip and (retirement := find_retirement(model_id))
        ]

    async def update_model(self, model_id: uuid.UUID, data: ModelUpdate) -> ModelRead:
        _guard(data.base_url, self._settings)
        m = await self._fetch_model(model_id)
        # exclude_unset → unsent fields keep their current value; nullable
        # fields can be cleared by passing an explicit ``null``.
        update_data = data.model_dump(exclude_unset=True, exclude={"is_default"})
        for field, value in update_data.items():
            setattr(m, field, value)
        await self.session.commit()
        await self.session.refresh(m)
        if data.is_default is True:
            return await self._set_default(model_id)
        return ModelRead.model_validate(m)

    async def apply_models(
        self, entries: list[CatalogEntryIn], default_model_id: str
    ) -> list[ModelRead]:
        """Setup wizard: add the picked models and make one the default.

        Idempotent — model_ids already in the table are left as they are, so
        going back to this step and saving again changes only the default.
        """
        if default_model_id not in {e.model_id for e in entries}:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="The default model must be one of the selected models",
            )
        ids = [e.model_id for e in entries]
        result = await self.session.execute(
            select(LLMModel).where(LLMModel.model_id.in_(ids))
        )
        by_id = {m.model_id: m for m in result.scalars().all()}
        for entry in entries:
            if entry.model_id in by_id:
                continue
            row = LLMModel(  # type: ignore[call-arg]
                display_name=entry.display_name,
                model_id=entry.model_id,
                provider=entry.provider,
                description=entry.description,
                base_url=None,
                is_active=True,
                is_default=False,
            )
            self.session.add(row)
            by_id[entry.model_id] = row
        await self.session.commit()
        chosen = by_id[default_model_id]
        await self.session.refresh(chosen)
        await self._set_default(chosen.id)
        return await self.list_all_models()

    async def delete_model(self, model_id: uuid.UUID) -> None:
        m = await self._fetch_model(model_id)
        if m.is_default:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "Cannot delete the default model."
                    " Set another model as default first."
                ),
            )
        await self.session.delete(m)
        await self.session.commit()


def get_model_service(
    session: AsyncSession = Depends(get_session),
) -> ModelService:
    return ModelService(session)
