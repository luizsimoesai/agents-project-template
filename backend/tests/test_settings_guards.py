"""Production guards on Settings: refuse to boot with an insecure configuration."""

import base64
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from src.core.settings import Settings

BACKEND = Path(__file__).resolve().parents[1]
_KEY = base64.b64encode(b"k" * 32).decode()
_KEY_LINE = "- SECRETS_ENCRYPTION_KEY must be set"


def _make(**overrides: Any) -> Settings:
    base: dict[str, Any] = {
        "jwt_secret_key": "x" * 64,
        "postgres_password": "pw",
        "env_mode": "PRODUCTION",
        "cookie_secure": True,
        "secrets_encryption_key": _KEY,
        "auth_type": "custom",
        "debug": False,
        "fake_llm_enabled": False,
    }
    base.update(overrides)
    return Settings(_env_file=None, **base)  # type: ignore[call-arg]


def test_valid_production_boots() -> None:
    assert _make().is_production


@pytest.mark.parametrize(
    ("overrides", "line"),
    [
        ({"cookie_secure": False}, "- COOKIE_SECURE must be true"),
        ({"secrets_encryption_key": None}, _KEY_LINE),
        ({"secrets_encryption_key": "not-base64!"}, _KEY_LINE),
        (
            {"secrets_encryption_key": base64.b64encode(b"k" * 31).decode()},
            _KEY_LINE,
        ),
        ({"auth_type": "noop"}, "- AUTH_TYPE=noop disables authentication"),
        ({"debug": True}, "- DEBUG must be false"),
    ],
)
def test_each_violation_refused(overrides: dict[str, Any], line: str) -> None:
    with pytest.raises(ValidationError) as exc:
        _make(**overrides)
    msg = str(exc.value)
    assert "Refusing to start with ENV_MODE=PRODUCTION:" in msg
    assert line in msg


def test_all_violations_listed_together() -> None:
    with pytest.raises(ValidationError) as exc:
        _make(
            env_mode="PRODUCTION",
            cookie_secure=False,
            secrets_encryption_key=None,
            auth_type="noop",
            debug=True,
        )
    msg = str(exc.value)
    for line in (
        "COOKIE_SECURE must be true",
        "SECRETS_ENCRYPTION_KEY must be set",
        "AUTH_TYPE=noop",
        "DEBUG must be false",
    ):
        assert line in msg


def test_production_refuses_fake_provider() -> None:
    with pytest.raises(ValidationError, match="FAKE_LLM_ENABLED"):
        _make(fake_llm_enabled=True)


def test_fake_provider_requires_test_mode() -> None:
    match = "FAKE_LLM_ENABLED=true requires ENV_MODE=TEST"
    with pytest.raises(ValidationError, match=match):
        _make(env_mode="LOCAL", fake_llm_enabled=True)
    assert _make(env_mode="TEST", fake_llm_enabled=True).fake_llm_enabled


def test_env_mode_is_case_insensitive() -> None:
    assert _make(env_mode="test").env_mode == "TEST"


def test_dev_mode_is_permissive() -> None:
    s = _make(
        env_mode="LOCAL", cookie_secure=False, secrets_encryption_key=None, debug=True
    )
    assert not s.is_production


def test_app_env_file_override(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        f"JWT_SECRET_KEY={'y' * 64}\nPOSTGRES_PASSWORD=pw\nPOSTGRES_PORT=55432\n"
    )
    env = {"PATH": os.environ["PATH"], "APP_ENV_FILE": str(env_file)}
    out = subprocess.run(
        [
            sys.executable,
            "-c",
            "from src.core.settings import settings; print(settings.postgres_port)",
        ],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    assert out.stdout.strip() == "55432"
