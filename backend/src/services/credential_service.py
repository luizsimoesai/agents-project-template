"""Provider credentials: environment variables first, then the encrypted store.

Precedence: an environment variable (``ANTHROPIC_API_KEY`` …, as seen by the
backend process, which includes values Aegra loads from ``backend/.env``)
always wins over a value saved in the browser, so 12-factor deployments keep
working without the UI. A provider configured through the environment is
read-only in the UI.

API keys are encrypted with AES-256-GCM (``src.core.crypto``) using the
provider name as associated data. Nothing here ever logs or returns a key.
"""

from __future__ import annotations

import logging
import os
import uuid
from collections.abc import Mapping
from typing import NamedTuple

from aegra_api.core.orm import get_session
from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.crypto import (
    CURRENT_KEY_VERSION,
    DecryptionError,
    decrypt,
    encrypt,
    load_master_key,
    provider_aad,
)
from src.core.settings import Settings, settings
from src.core.url_guard import UnsafeURLError, guard_model_url
from src.models.provider_credential import (
    PROVIDERS,
    TEST_PROVIDERS,
    ProviderCredential,
)
from src.schemas.provider import CredentialSource, ProviderStatus

logger = logging.getLogger("src.credentials")

ENV_VARS: Mapping[str, str] = {
    "anthropic": "ANTHROPIC_API_KEY",
    "openai": "OPENAI_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
    "ollama": "OLLAMA_BASE_URL",
}
URL_PROVIDERS = frozenset({"ollama"})
DEFAULT_OLLAMA_URL = "http://localhost:11434"
_MASK_MIN_LEN = 12

__all__ = [
    "CredentialService",
    "CredentialSource",
    "MissingCredentialError",
    "ResolvedCredential",
    "UndecryptableCredentialError",
    "get_credential_service",
    "mask",
]


class MissingCredentialError(Exception):
    def __init__(self, provider: str) -> None:
        super().__init__(
            f"No API key configured for provider '{provider}'. "
            "Add one in Admin → Providers."
        )


class UndecryptableCredentialError(Exception):
    def __init__(self, provider: str) -> None:
        super().__init__(
            f"Credential for provider '{provider}' cannot be decrypted. "
            "Re-enter it in Admin → Providers."
        )


class ResolvedCredential(NamedTuple):
    api_key: str | None
    base_url: str | None
    source: CredentialSource
    revision: int


def mask(key: str) -> str:
    """Show a key's prefix and last four characters only: ``sk-…a1b2``."""
    if len(key) >= _MASK_MIN_LEN:
        return f"{key[:3]}…{key[-4:]}"
    return f"…{key[-2:]}"


class CredentialService:
    def __init__(
        self,
        session: AsyncSession,
        *,
        environ: Mapping[str, str] = os.environ,
        settings: Settings = settings,
    ) -> None:
        self.session = session
        self._environ = environ
        self._settings = settings

    # --- helpers ---------------------------------------------------------

    def available_providers(self) -> tuple[str, ...]:
        if self._settings.fake_llm_enabled:
            return PROVIDERS + TEST_PROVIDERS
        return PROVIDERS

    def _env_value(self, provider: str) -> str | None:
        var = ENV_VARS.get(provider)
        value = self._environ.get(var, "").strip() if var else ""
        return value or None

    def _keys(self) -> dict[int, bytes] | None:
        secret = self._settings.secrets_encryption_key
        if secret is None or not self._settings.has_valid_master_key:
            return None
        return {CURRENT_KEY_VERSION: load_master_key(secret.get_secret_value())}

    def _decrypt(self, row: ProviderCredential) -> str | None:
        keys = self._keys()
        if keys is None or row.encrypted_api_key is None:
            return None
        try:
            return decrypt(
                row.encrypted_api_key, aad=provider_aad(row.provider), keys=keys
            )
        except DecryptionError:
            return None

    def _check_known(self, provider: str) -> None:
        if provider not in self.available_providers():
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown provider")

    def _check_editable(self, provider: str) -> None:
        if self._env_value(provider) is not None:
            raise HTTPException(status.HTTP_409_CONFLICT, "Configured via environment")

    def _status(self, provider: str, row: ProviderCredential | None) -> ProviderStatus:
        env = self._env_value(provider)
        is_url = provider in URL_PROVIDERS
        if env is not None:
            return ProviderStatus(
                provider=provider,
                source=CredentialSource.ENV,
                masked=None if is_url else mask(env),
                base_url=env if is_url else None,
                status="ok",
                editable=False,
            )
        if row is None:
            return ProviderStatus(
                provider=provider,
                source=CredentialSource.NONE,
                masked=None,
                base_url=None,
                status="missing",
                editable=True,
            )
        if is_url:
            return ProviderStatus(
                provider=provider,
                source=CredentialSource.DB,
                masked=None,
                base_url=row.base_url,
                status="ok",
                editable=True,
            )
        plain = self._decrypt(row)
        return ProviderStatus(
            provider=provider,
            source=CredentialSource.DB,
            masked=mask(plain) if plain else f"…{row.key_last4 or ''}",
            base_url=None,
            status="ok" if plain else "undecryptable",
            editable=True,
        )

    # --- public API ------------------------------------------------------

    async def list(self) -> list[ProviderStatus]:
        result = await self.session.execute(select(ProviderCredential))
        rows = {r.provider: r for r in result.scalars().all()}
        return [self._status(p, rows.get(p)) for p in self.available_providers()]

    async def configured_providers(self) -> set[str]:
        return {
            s.provider
            for s in await self.list()
            if s.source is not CredentialSource.NONE and s.status == "ok"
        }

    async def upsert(
        self,
        provider: str,
        *,
        api_key: str | None,
        base_url: str | None,
        actor_id: uuid.UUID,
    ) -> ProviderStatus:
        self._check_known(provider)
        self._check_editable(provider)
        url = (base_url or "").strip()
        key = (api_key or "").strip()
        encrypted: bytes | None = None
        if provider in URL_PROVIDERS:
            if not url:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_CONTENT, "Server URL is required"
                )
            try:
                guard_model_url(url, self._settings)
            except UnsafeURLError as err:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_CONTENT, str(err)
                ) from err
        else:
            if not key:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_CONTENT, "API key is required"
                )
            keys = self._keys()
            if keys is None:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    "SECRETS_ENCRYPTION_KEY is missing or invalid. Run make setup.",
                )
            encrypted = encrypt(
                key, aad=provider_aad(provider), key=keys[CURRENT_KEY_VERSION]
            )

        row = await self.session.get(ProviderCredential, provider)
        action = "updated" if row is not None else "created"
        if row is None:
            row = ProviderCredential(provider=provider)  # type: ignore[call-arg]
            self.session.add(row)
        else:
            row.revision += 1
        if provider in URL_PROVIDERS:
            row.base_url = url
        else:
            row.encrypted_api_key = encrypted
            row.key_last4 = key[-4:]
        row.updated_by = actor_id
        await self.session.commit()
        logger.info(
            "provider_credential.%s provider=%s user_id=%s",
            action,
            provider,
            actor_id,
        )
        return self._status(provider, row)

    async def delete(self, provider: str, *, actor_id: uuid.UUID) -> None:
        self._check_known(provider)
        self._check_editable(provider)
        row = await self.session.get(ProviderCredential, provider)
        if row is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Provider is not configured")
        await self.session.delete(row)
        await self.session.commit()
        logger.info(
            "provider_credential.deleted provider=%s user_id=%s", provider, actor_id
        )

    async def resolve(self, provider: str) -> ResolvedCredential:
        """Credential to use for a model call. Env first, then the DB."""
        env = self._env_value(provider)
        is_url = provider in URL_PROVIDERS
        if env is not None:
            return ResolvedCredential(
                api_key=None if is_url else env,
                base_url=env if is_url else None,
                source=CredentialSource.ENV,
                revision=0,
            )
        if provider not in PROVIDERS:
            # Not managed here (e.g. a provider added by hand to the catalogue):
            # let the LangChain integration read its own env vars.
            return ResolvedCredential(None, None, CredentialSource.NONE, 0)
        row = await self.session.get(ProviderCredential, provider)
        if is_url:
            if row is None or not row.base_url:
                return ResolvedCredential(
                    None, DEFAULT_OLLAMA_URL, CredentialSource.NONE, 0
                )
            return ResolvedCredential(
                None, row.base_url, CredentialSource.DB, row.revision
            )
        if row is None or row.encrypted_api_key is None:
            raise MissingCredentialError(provider)
        plain = self._decrypt(row)
        if plain is None:
            raise UndecryptableCredentialError(provider)
        return ResolvedCredential(plain, None, CredentialSource.DB, row.revision)


def get_credential_service(
    session: AsyncSession = Depends(get_session),
) -> CredentialService:
    return CredentialService(session)
