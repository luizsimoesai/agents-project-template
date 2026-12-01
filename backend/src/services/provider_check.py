"""Server-side "Test connection" for LLM providers.

One minimal, free call per provider with a short timeout. Errors are mapped
to fixed, readable strings: provider or httpx messages are never returned,
since they may echo the key back.
"""

from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING

import httpx

from src.core.url_guard import UnsafeURLError, guard_model_url
from src.schemas.provider import ProviderTestResult

if TYPE_CHECKING:
    from src.core.settings import Settings

TIMEOUT_SECONDS = 5.0
_AUTH_FAILURES = {401, 403}

_ENDPOINTS = {
    "anthropic": "https://api.anthropic.com/v1/models",
    "openai": "https://api.openai.com/v1/models",
    "openrouter": "https://openrouter.ai/api/v1/key",
}


def _fail(error: str) -> ProviderTestResult:
    return ProviderTestResult(ok=False, error=error)


def _headers(provider: str, api_key: str) -> dict[str, str]:
    if provider == "anthropic":
        return {"x-api-key": api_key, "anthropic-version": "2023-06-01"}
    return {"authorization": f"Bearer {api_key}"}


def _ollama_has_model(tags: object, model: str) -> bool:
    names = {
        m.get("name")
        for m in (tags.get("models", []) if isinstance(tags, dict) else [])
        if isinstance(m, dict)
    }
    return model in names or f"{model}:latest" in names


async def _get(
    client: httpx.AsyncClient, url: str, headers: dict[str, str]
) -> httpx.Response:
    return await client.get(url, headers=headers, timeout=TIMEOUT_SECONDS)


async def check(  # noqa: PLR0911, PLR0912, PLR0913 — one flat branch per outcome
    provider: str,
    *,
    api_key: str | None = None,
    base_url: str | None = None,
    model: str | None = None,
    client: httpx.AsyncClient | None = None,
    settings: Settings | None = None,
) -> ProviderTestResult:
    if provider == "fake":
        ok = bool(api_key and api_key.startswith("fake-valid-"))
        return ProviderTestResult(ok=True) if ok else _fail("Invalid API key")

    if provider == "ollama":
        if not base_url:
            return _fail("Enter the server URL to test")
        if settings is None:
            from src.core.settings import settings as app_settings  # noqa: PLC0415

            settings = app_settings
        try:
            guard_model_url(base_url, settings)
        except UnsafeURLError as err:
            return _fail(str(err))
        url = f"{base_url.rstrip('/')}/api/tags"
        headers: dict[str, str] = {}
    else:
        if not api_key:
            return _fail("Enter an API key to test")
        url = _ENDPOINTS[provider]
        headers = _headers(provider, api_key)

    owns_client = client is None
    http = client or httpx.AsyncClient()
    try:
        resp = await _get(http, url, headers)
    except httpx.TimeoutException:
        return _fail(f"Timed out after {TIMEOUT_SECONDS:g} seconds")
    except httpx.HTTPError:
        return _fail("Could not reach host")
    finally:
        if owns_client:
            await http.aclose()

    if resp.status_code in _AUTH_FAILURES:
        return _fail("Invalid API key")
    if resp.status_code != 200:  # noqa: PLR2004
        return _fail(f"Unexpected response (HTTP {resp.status_code})")
    if provider == "ollama" and model:
        try:
            tags = resp.json()
        except ValueError:
            return _fail("Unexpected response (HTTP 200)")
        if not _ollama_has_model(tags, model):
            return _fail(f"Model '{model}' not found on this Ollama server")
    return ProviderTestResult(ok=True)


async def _can_chat(http: httpx.AsyncClient, base_url: str, name: str) -> bool:
    """False only when Ollama says the model cannot chat (e.g. embeddings).
    Older servers report no capabilities; those models are kept."""
    try:
        resp = await http.post(
            f"{base_url.rstrip('/')}/api/show",
            json={"model": name},
            timeout=TIMEOUT_SECONDS,
        )
        caps = resp.json().get("capabilities") if resp.status_code == 200 else None  # noqa: PLR2004
    except (httpx.HTTPError, ValueError, AttributeError):
        return True
    return not isinstance(caps, list) or "completion" in caps


async def list_ollama_models(
    base_url: str,
    *,
    client: httpx.AsyncClient | None = None,
    settings: Settings | None = None,
) -> list[str]:
    """Names of the chat models installed on an Ollama server, sorted.

    Used by the setup catalogue, so a resumed wizard still offers Ollama
    models after the name typed in the browser is gone. Best effort: an
    unsafe URL, an unreachable server or an unexpected answer gives [].
    """
    if settings is None:
        from src.core.settings import settings as app_settings  # noqa: PLC0415

        settings = app_settings
    try:
        guard_model_url(base_url, settings)
    except UnsafeURLError:
        return []
    owns_client = client is None
    http = client or httpx.AsyncClient()
    try:
        resp = await http.get(
            f"{base_url.rstrip('/')}/api/tags", timeout=TIMEOUT_SECONDS
        )
        if resp.status_code != 200:  # noqa: PLR2004
            return []
        models = resp.json().get("models")
        if not isinstance(models, list):
            return []
        names = sorted(
            {m["name"] for m in models if isinstance(m, dict) and m.get("name")}
        )
        chat = await asyncio.gather(*(_can_chat(http, base_url, n) for n in names))
        return [n for n, ok in zip(names, chat, strict=True) if ok]
    except (httpx.HTTPError, ValueError, AttributeError):
        return []
    finally:
        if owns_client:
            await http.aclose()
