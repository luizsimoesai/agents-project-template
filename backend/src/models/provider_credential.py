import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Integer, LargeBinary, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.models.user import table_registry

# Providers an admin can configure in the browser. "fake" exists only with
# ENV_MODE=TEST + FAKE_LLM_ENABLED=true (E2E).
PROVIDERS = ("anthropic", "openai", "openrouter", "ollama")
TEST_PROVIDERS = ("fake",)


@table_registry.mapped_as_dataclass
class ProviderCredential:
    """One row per provider. API keys are AES-256-GCM encrypted (src.core.crypto)."""

    __tablename__ = "provider_credentials"

    provider: Mapped[str] = mapped_column(String, primary_key=True)
    encrypted_api_key: Mapped[bytes | None] = mapped_column(
        LargeBinary, nullable=True, default=None
    )
    # Display only (e.g. "a1b2"); never enough to use the key.
    key_last4: Mapped[str | None] = mapped_column(String, nullable=True, default=None)
    base_url: Mapped[str | None] = mapped_column(String, nullable=True, default=None)
    # Bumped on every change; part of the model client cache key so a new key
    # takes effect without restarting the backend.
    revision: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )
    updated_at: Mapped[datetime] = mapped_column(
        init=False, server_default=func.now(), onupdate=func.now()
    )
