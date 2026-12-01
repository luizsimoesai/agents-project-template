from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, SecretStr


class CredentialSource(StrEnum):
    ENV = "env"
    DB = "db"
    NONE = "none"


class ProviderStatus(BaseModel):
    """What the API shows about a provider. Never contains the key itself."""

    provider: str
    source: CredentialSource
    masked: str | None
    base_url: str | None
    status: Literal["ok", "undecryptable", "missing"]
    editable: bool


class PasswordConfirmed(BaseModel):
    """Base for sensitive actions: the caller re-enters their password."""

    current_password: str


class ProviderUpsert(PasswordConfirmed):
    api_key: SecretStr | None = None
    base_url: str | None = None


class ProviderDelete(PasswordConfirmed):
    pass


class ProviderTestRequest(BaseModel):
    api_key: SecretStr | None = None
    base_url: str | None = None
    model: str | None = None


class ProviderTestResult(BaseModel):
    ok: bool
    error: str | None = None
