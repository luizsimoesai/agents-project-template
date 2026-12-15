"""LLM provider credentials (admin only).

Writes (save, replace, remove) require ``current_password`` in the body of
each request; "Test connection" does not, since it changes nothing.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, status

from src.api.deps import PasswordVerifier, get_password_verifier
from src.core.rate_limit import limiter
from src.core.security import get_current_admin
from src.schemas.provider import (
    ProviderDelete,
    ProviderStatus,
    ProviderTestRequest,
    ProviderTestResult,
    ProviderUpsert,
)
from src.schemas.user import UserRead
from src.services.credential_service import (
    CredentialService,
    MissingCredentialError,
    UndecryptableCredentialError,
    get_credential_service,
)
from src.services.provider_check import check

router = APIRouter(
    prefix="/providers",
    tags=["providers"],
    dependencies=[Depends(get_current_admin)],
)

Admin = Annotated[UserRead, Depends(get_current_admin)]
Service = Annotated[CredentialService, Depends(get_credential_service)]
Verifier = Annotated[PasswordVerifier, Depends(get_password_verifier)]


@router.get("")
async def list_providers(service: Service) -> list[ProviderStatus]:
    """Every provider with its source (env/db/none) and a masked key."""
    return await service.list()


@router.put("/{provider}")
@limiter.limit("5/minute")
async def save_provider(  # noqa: PLR0913, PLR0917 — FastAPI dependencies
    request: Request,
    provider: str,
    data: ProviderUpsert,
    admin: Admin,
    service: Service,
    verifier: Verifier,
) -> ProviderStatus:
    """Create or replace a provider credential. Requires current_password."""
    await verifier.verify(admin.id, data.current_password)
    return await service.upsert(
        provider,
        api_key=data.api_key.get_secret_value() if data.api_key else None,
        base_url=data.base_url,
        actor_id=admin.id,
    )


@router.delete("/{provider}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("5/minute")
async def delete_provider(  # noqa: PLR0913, PLR0917 — FastAPI dependencies
    request: Request,
    provider: str,
    data: ProviderDelete,
    admin: Admin,
    service: Service,
    verifier: Verifier,
) -> None:
    """Remove a stored credential. Requires current_password."""
    await verifier.verify(admin.id, data.current_password)
    await service.delete(provider, actor_id=admin.id)


@router.post("/{provider}/test")
@limiter.limit("10/minute")
async def test_provider(
    request: Request,
    provider: str,
    data: ProviderTestRequest,
    service: Service,
) -> ProviderTestResult:
    """Check a key or URL against the provider (stored value if none is sent)."""
    api_key = data.api_key.get_secret_value().strip() if data.api_key else None
    base_url = (data.base_url or "").strip() or None
    if not api_key and not base_url:
        try:
            resolved = await service.resolve(provider)
        except (MissingCredentialError, UndecryptableCredentialError):
            resolved = None
        if resolved is not None:
            api_key, base_url = resolved.api_key, resolved.base_url
    return await check(provider, api_key=api_key, base_url=base_url, model=data.model)
