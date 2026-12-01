"""Server-side "Test connection": minimal call, short timeout, fixed messages."""

import base64
import json

import httpx
import pytest

from src.core.settings import Settings
from src.services.provider_check import check, list_ollama_models

SECRET = "sk-secret-value-123456"


def _client(handler: object) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("provider", "url", "header", "value"),
    [
        ("anthropic", "https://api.anthropic.com/v1/models", "x-api-key", SECRET),
        (
            "openai",
            "https://api.openai.com/v1/models",
            "authorization",
            f"Bearer {SECRET}",
        ),
        (
            "openrouter",
            "https://openrouter.ai/api/v1/key",
            "authorization",
            f"Bearer {SECRET}",
        ),
    ],
)
async def test_key_providers_success(
    provider: str, url: str, header: str, value: str
) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"data": []})

    result = await check(provider, api_key=SECRET, client=_client(handler))
    assert result.ok is True
    assert str(seen[0].url) == url
    assert seen[0].headers[header] == value
    if provider == "anthropic":
        assert seen[0].headers["anthropic-version"] == "2023-06-01"


@pytest.mark.parametrize("code", [401, 403])
async def test_invalid_key(code: int) -> None:
    result = await check(
        "openai",
        api_key=SECRET,
        client=_client(lambda _r: httpx.Response(code, text=f"bad key {SECRET}")),
    )
    assert result.ok is False
    assert result.error == "Invalid API key"


async def test_unexpected_status() -> None:
    result = await check(
        "openai", api_key=SECRET, client=_client(lambda _r: httpx.Response(500))
    )
    assert result.error == "Unexpected response (HTTP 500)"


async def test_connect_error_message_is_fixed() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"boom {SECRET}", request=request)

    result = await check("anthropic", api_key=SECRET, client=_client(handler))
    assert result.error == "Could not reach host"
    assert SECRET not in result.model_dump_json()


async def test_timeout_message() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    result = await check("anthropic", api_key=SECRET, client=_client(handler))
    assert result.error == "Timed out after 5 seconds"


async def test_missing_key() -> None:
    result = await check("openai", api_key=None)
    assert result.error == "Enter an API key to test"


async def test_ollama_lists_tags_and_checks_model() -> None:
    tags = {"models": [{"name": "llama3.2:latest"}, {"name": "qwen3:8b"}]}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/show":
            return httpx.Response(200, json={"capabilities": ["completion"]})
        assert str(request.url) == "http://localhost:11434/api/tags"
        return httpx.Response(200, json=tags)

    client = _client(handler)
    ok = await check("ollama", base_url="http://localhost:11434/", client=client)
    assert ok.ok
    assert (
        await check(
            "ollama", base_url="http://localhost:11434", model="llama3.2", client=client
        )
    ).ok
    assert (
        await check(
            "ollama", base_url="http://localhost:11434", model="qwen3:8b", client=client
        )
    ).ok
    missing = await check(
        "ollama", base_url="http://localhost:11434", model="nope", client=client
    )
    assert missing.error == "Model 'nope' not found on this Ollama server"


async def test_ollama_requires_url() -> None:
    assert (
        await check("ollama", base_url=None)
    ).error == "Enter the server URL to test"


@pytest.mark.parametrize(("key", "ok"), [("fake-valid-123", True), ("bad-key", False)])
async def test_fake_provider(key: str, ok: bool) -> None:
    result = await check("fake", api_key=key)
    assert result.ok is ok
    if not ok:
        assert result.error == "Invalid API key"


# --- list_ollama_models: what the setup catalogue offers after a resume -----


async def test_list_ollama_models_returns_installed_names() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/show":
            return httpx.Response(200, json={"capabilities": ["completion"]})
        assert str(request.url) == "http://localhost:11434/api/tags"
        return httpx.Response(
            200,
            json={"models": [{"name": "qwen3.5:0.8b"}, {"name": "llama3.2:latest"}]},
        )

    names = await list_ollama_models("http://localhost:11434/", client=_client(handler))
    assert names == ["llama3.2:latest", "qwen3.5:0.8b"]


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(500),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json={"unexpected": True}),
    ],
)
async def test_list_ollama_models_empty_on_bad_answer(response: httpx.Response) -> None:
    names = await list_ollama_models(
        "http://localhost:11434", client=_client(lambda _r: response)
    )
    assert names == []


async def test_list_ollama_models_empty_when_unreachable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    assert await list_ollama_models("http://localhost:1", client=_client(handler)) == []


async def test_list_ollama_models_respects_the_url_guard() -> None:
    called = False

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200, json={"models": [{"name": "x"}]})

    prod = Settings(  # type: ignore[call-arg]
        _env_file=None,
        jwt_secret_key="x" * 64,
        postgres_password="pw",
        env_mode="PRODUCTION",
        cookie_secure=True,
        debug=False,
        secrets_encryption_key=base64.b64encode(b"\x01" * 32).decode(),
    )
    names = await list_ollama_models(
        "http://127.0.0.1:11434", client=_client(handler), settings=prod
    )
    assert names == []
    assert called is False


async def test_list_ollama_models_keeps_only_chat_models() -> None:
    caps = {
        "qwen3.5:0.8b": ["completion", "tools"],
        "bge-m3:latest": ["embedding"],
        "old-model": None,  # older Ollama: no capabilities field → kept
    }

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": n} for n in caps]})
        name = json.loads(request.content)["model"]
        body = {} if caps[name] is None else {"capabilities": caps[name]}
        return httpx.Response(200, json=body)

    names = await list_ollama_models("http://localhost:11434", client=_client(handler))
    assert names == ["old-model", "qwen3.5:0.8b"]
