"""SSRF guard for model / provider URLs (production only)."""

import uuid
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from src.core.settings import Settings
from src.core.url_guard import UnsafeURLError, assert_public_url, guard_model_url

MESSAGE = (
    "This URL points to a private or reserved address. "
    "Set ALLOW_PRIVATE_MODEL_URLS=true to allow it."
)


def _resolver(*ips: str) -> Any:
    def resolve(_host: str, _port: int) -> list[str]:
        return list(ips)

    return resolve


def _settings(**kw: Any) -> Settings:
    base: dict[str, Any] = {
        "jwt_secret_key": "x" * 64,
        "postgres_password": "pw",
        "env_mode": "PRODUCTION",
        "cookie_secure": True,
        "secrets_encryption_key": "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
    }
    base.update(kw)
    return Settings(_env_file=None, **base)  # type: ignore[call-arg]


@pytest.mark.parametrize(
    "ip",
    [
        "10.0.0.5",
        "172.16.0.1",
        "192.168.1.10",
        "127.0.0.1",
        "169.254.169.254",
        "169.254.10.1",
        "224.0.0.1",
        "0.0.0.0",
        "240.0.0.1",
        "::1",
        "fe80::1",
        "fc00::1",
        "fd00:ec2::254",
        "ff02::1",
        "::",
    ],
)
def test_rejects_non_public_ip(ip: str) -> None:
    with pytest.raises(UnsafeURLError) as exc:
        assert_public_url("http://model.example.com:11434", resolver=_resolver(ip))
    assert str(exc.value) == MESSAGE


def test_rejects_when_any_resolved_address_is_private() -> None:
    with pytest.raises(UnsafeURLError):
        assert_public_url(
            "https://model.example.com", resolver=_resolver("8.8.8.8", "10.0.0.1")
        )


def test_ip_literal_checked_without_resolution() -> None:
    with pytest.raises(UnsafeURLError):
        assert_public_url("http://[::1]:11434", resolver=_resolver("8.8.8.8"))


@pytest.mark.parametrize(
    "url", ["ftp://example.com", "file:///etc/passwd", "gopher://x", "nope"]
)
def test_rejects_non_http_schemes(url: str) -> None:
    with pytest.raises(UnsafeURLError):
        assert_public_url(url, resolver=_resolver("8.8.8.8"))


def test_unresolvable_host_rejected() -> None:
    def fail(_h: str, _p: int) -> list[str]:
        raise OSError("no such host")

    with pytest.raises(UnsafeURLError):
        assert_public_url("https://does-not-exist.invalid", resolver=fail)


def test_public_passes() -> None:
    assert_public_url(
        "https://api.example.com/v1",
        resolver=_resolver("93.184.216.34", "2606:2800::1"),
    )


def test_guard_allows_localhost_outside_production() -> None:
    guard_model_url(
        "http://localhost:11434", _settings(env_mode="LOCAL", cookie_secure=False)
    )


def test_guard_allows_private_with_flag() -> None:
    guard_model_url("http://localhost:11434", _settings(allow_private_model_urls=True))


def test_guard_blocks_in_production() -> None:
    with pytest.raises(UnsafeURLError):
        guard_model_url("http://127.0.0.1:11434", _settings())


def test_guard_ignores_empty() -> None:
    guard_model_url(None, _settings())
    guard_model_url("", _settings())


# ── call sites ────────────────────────────────────────────────────────────────


async def test_credential_upsert_rejects_private_ollama_url() -> None:
    from src.services.credential_service import CredentialService  # noqa: PLC0415

    session = MagicMock()
    session.get = AsyncMock(return_value=None)
    svc = CredentialService(session, environ={}, settings=_settings())
    with pytest.raises(HTTPException) as exc:
        await svc.upsert(
            "ollama",
            api_key=None,
            base_url="http://127.0.0.1:11434",
            actor_id=uuid.uuid4(),
        )
    assert exc.value.status_code == 422  # noqa: PLR2004
    assert exc.value.detail == MESSAGE
    session.add.assert_not_called()


async def test_provider_check_rejects_private_url() -> None:
    from src.services.provider_check import check  # noqa: PLC0415

    client = MagicMock()
    result = await check(
        "ollama", base_url="http://169.254.169.254", client=client, settings=_settings()
    )
    assert result.ok is False
    assert result.error == MESSAGE
    client.get.assert_not_called()


@pytest.mark.parametrize("method", ["create", "update"])
async def test_model_service_rejects_private_base_url(
    method: str, mock_session: Any
) -> None:
    from src.schemas.llm_model import ModelCreate, ModelUpdate  # noqa: PLC0415
    from src.services.model_service import ModelService  # noqa: PLC0415

    svc = ModelService(mock_session, settings=_settings())
    call = (
        svc.create_model(
            ModelCreate(
                display_name="x",
                model_id="ollama:x",
                provider="ollama",
                base_url="http://10.0.0.1:11434",
            )
        )
        if method == "create"
        else svc.update_model(uuid.uuid4(), ModelUpdate(base_url="http://10.0.0.1"))
    )
    with pytest.raises(HTTPException) as exc:
        await call
    assert exc.value.status_code == 422  # noqa: PLR2004
    mock_session.add.assert_not_called()
    mock_session.commit.assert_not_called()


def test_model_load_rejects_private_url_on_cache_miss() -> None:
    from src.agent.model import ModelConfig, _load, clear_model_cache  # noqa: PLC0415
    from src.services.credential_service import CredentialSource  # noqa: PLC0415

    clear_model_cache()
    cfg = ModelConfig(
        "ollama", "llama3", None, "http://127.0.0.1:11434", CredentialSource.DB, 1
    )
    with (
        patch("src.agent.model.settings", _settings()),
        patch("src.agent.model.init_chat_model") as init,
        pytest.raises(UnsafeURLError),
    ):
        _load(cfg)
    init.assert_not_called()
