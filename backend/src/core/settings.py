import base64
import binascii
import os
from typing import Literal, Self

from pydantic import SecretStr, computed_field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_MIN_JWT_SECRET_LEN = 32
_MASTER_KEY_BYTES = 32

EnvMode = Literal["LOCAL", "DEVELOPMENT", "PRODUCTION", "TEST"]


def _is_valid_master_key(value: SecretStr | None) -> bool:
    if value is None:
        return False
    try:
        raw = base64.b64decode(value.get_secret_value(), validate=True)
    except (binascii.Error, ValueError):
        return False
    return len(raw) == _MASTER_KEY_BYTES


class Settings(BaseSettings):
    # APP_ENV_FILE lets isolated runs (E2E, CI) point at a temp file so the
    # developer's real .env is never read.
    model_config = SettingsConfigDict(
        env_file=os.environ.get("APP_ENV_FILE", ".env"), extra="ignore"
    )

    database_url: str | None = None
    postgres_user: str = "backend"
    postgres_password: str
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_db: str = "backend"

    jwt_secret_key: str
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7

    @field_validator("jwt_secret_key")
    @classmethod
    def _validate_jwt_secret(cls, v: str) -> str:
        if len(v) < _MIN_JWT_SECRET_LEN:
            raise ValueError(
                f"JWT_SECRET_KEY must be at least {_MIN_JWT_SECRET_LEN} characters. "
                "Generate one with: openssl rand -hex 32"
            )
        return v

    # When True, every SQL statement is printed to stdout. Keep False in production.
    db_echo_log: bool = False
    sqlalchemy_pool_size: int = 2
    sqlalchemy_max_overflow: int = 0

    # Set False in tests (or if rate limiting is enforced upstream by a CDN/proxy).
    rate_limit_enabled: bool = True

    # Auth cookie flags. Set COOKIE_SECURE=false for HTTP dev; production must
    # leave this True so cookies are not transmitted over plain HTTP.
    cookie_secure: bool = True

    # Shared with Aegra (ENV_MODE, AUTH_TYPE, DEBUG are also read by it).
    env_mode: EnvMode = "LOCAL"
    debug: bool = False
    auth_type: str = "custom"

    # AES-256-GCM master key for provider credentials stored in the database:
    # 32 random bytes, base64-encoded. Optional outside production.
    secrets_encryption_key: SecretStr | None = None

    # In production, model/provider URLs pointing at private or reserved
    # addresses are rejected (SSRF guard) unless this is true.
    allow_private_model_urls: bool = False

    # Test-only fake LLM provider (E2E). Requires ENV_MODE=TEST.
    fake_llm_enabled: bool = False

    # Public origin of the frontend; drives generated CORS settings.
    public_url: str = "http://localhost:3000"
    cors_origins: str = ""

    @field_validator("env_mode", mode="before")
    @classmethod
    def _upper_env_mode(cls, v: object) -> object:
        # .env.example carries an inline comment; strip it defensively.
        return v.split("#")[0].strip().upper() if isinstance(v, str) else v

    @field_validator("secrets_encryption_key", mode="before")
    @classmethod
    def _empty_key_is_none(cls, v: object) -> object:
        return None if isinstance(v, str) and not v.strip() else v

    @property
    def is_production(self) -> bool:
        return self.env_mode == "PRODUCTION"

    @property
    def has_valid_master_key(self) -> bool:
        return _is_valid_master_key(self.secrets_encryption_key)

    @model_validator(mode="after")
    def _production_guards(self) -> Self:
        if self.fake_llm_enabled and self.env_mode not in ("TEST", "PRODUCTION"):
            raise ValueError("FAKE_LLM_ENABLED=true requires ENV_MODE=TEST")
        if not self.is_production:
            return self
        problems: list[str] = []
        if not self.cookie_secure:
            problems.append("- COOKIE_SECURE must be true")
        if not self.has_valid_master_key:
            problems.append(
                "- SECRETS_ENCRYPTION_KEY must be set to 32 random bytes, "
                "base64-encoded (run make prod-up to generate one)"
            )
        if self.auth_type.strip().lower() == "noop":
            problems.append("- AUTH_TYPE=noop disables authentication")
        if self.debug:
            problems.append("- DEBUG must be false")
        if self.fake_llm_enabled:
            problems.append("- FAKE_LLM_ENABLED must be false")
        if problems:
            raise ValueError(
                "Refusing to start with ENV_MODE=PRODUCTION:\n" + "\n".join(problems)
            )
        return self

    @computed_field  # type: ignore[prop-decorator]
    @property
    def db_url(self) -> str:
        if self.database_url:
            return self.database_url
        return (
            f"postgresql+asyncpg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )


settings = Settings()
