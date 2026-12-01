"""Browser onboarding (/setup wizard).

``GET /setup/status`` is public — it returns only booleans and the current
step, so it reveals nothing beyond "does an account exist yet". Everything
else is admin only.
"""

import logging
from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from src.core.rate_limit import limiter
from src.core.security import get_current_admin
from src.core.settings import settings
from src.schemas.llm_model import ModelRead
from src.schemas.setup import ApplyModels, CatalogEntry, SetupProgress, SetupStatus
from src.services.catalog import (
    catalogue_path,
    filter_seeds_by_providers,
    load_seed_catalogue,
)
from src.services.credential_service import CredentialService, get_credential_service
from src.services.model_service import ModelService, get_model_service
from src.services.provider_check import list_ollama_models
from src.services.setup_service import SetupService, get_setup_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/setup", tags=["setup"])
admin_only = [Depends(get_current_admin)]

Setup = Annotated[SetupService, Depends(get_setup_service)]
Models = Annotated[ModelService, Depends(get_model_service)]
Credentials = Annotated[CredentialService, Depends(get_credential_service)]
OllamaLister = Callable[[], Awaitable[list[str]]]


def get_ollama_models(credentials: Credentials) -> OllamaLister:
    """Lists the models installed on the configured Ollama server."""

    async def installed() -> list[str]:
        resolved = await credentials.resolve("ollama")
        return await list_ollama_models(resolved.base_url) if resolved.base_url else []

    return installed


@router.get("/status")
@limiter.limit("60/minute")
async def get_status(request: Request, service: Setup) -> SetupStatus:
    """Public: whether an admin is still needed and where the wizard is."""
    return await service.get_status()


@router.patch("/progress", dependencies=admin_only)
async def set_progress(data: SetupProgress, service: Setup) -> SetupStatus:
    """Save the wizard's position, skip it, resume it, or finish it."""
    return await service.set_progress(data.status, data.step)


@router.get("/catalog", dependencies=admin_only)
async def get_catalog(
    credentials: Credentials,
    models: Models,
    ollama_models: Annotated[OllamaLister, Depends(get_ollama_models)],
    ollama_model: Annotated[str | None, Query(max_length=200)] = None,
) -> list[CatalogEntry]:
    """Curated models for the providers that have a credential, plus the
    models installed on a connected Ollama server and a typed Ollama name."""
    providers = await credentials.configured_providers()
    seeds = load_seed_catalogue(catalogue_path(settings.env_mode))
    if "ollama" in providers:
        names = await ollama_models()
        typed = (ollama_model or "").strip()
        if typed and typed not in names:
            names = [*names, typed]
        ollama_entries: list[dict[str, object]] = [
            {
                "model_id": f"ollama:{name}",
                "display_name": f"{name} (Ollama)",
                "provider": "ollama",
                "description": "Local model served by Ollama",
            }
            for name in names
        ]
        seeds = [*seeds, *ollama_entries]
    added = {m.model_id for m in await models.list_all_models()}
    return [
        CatalogEntry.model_validate(
            {**seed, "already_added": seed["model_id"] in added}
        )
        for seed in filter_seeds_by_providers(seeds, providers)
    ]


@router.post("/models", dependencies=admin_only)
async def apply_models(data: ApplyModels, models: Models) -> list[ModelRead]:
    """Add the picked models (idempotent) and set the default."""
    return await models.apply_models(data.models, data.default_model_id)


_BANNER = "=" * 72


async def warn_if_unclaimed(
    *, is_production: bool, count_users: Callable[[], Awaitable[int]]
) -> None:
    """Startup: in production, shout if nobody has claimed the admin account."""
    if not is_production or await count_users() > 0:
        return
    logger.warning(
        "\n%s\nNo account exists. The first person to open /setup becomes admin. "
        "Run create-admin now.\n%s",
        _BANNER,
        _BANNER,
    )
