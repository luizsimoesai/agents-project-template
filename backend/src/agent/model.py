"""Runtime model selection: shared context schema and middleware for all agents."""

from __future__ import annotations

import hashlib
import os
from collections import OrderedDict
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Annotated, Any, NamedTuple, cast

from langchain.agents.middleware import ModelRequest, ModelResponse, wrap_model_call
from langchain.chat_models import init_chat_model
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, SystemMessage
from sqlalchemy import select

from src.core.settings import settings
from src.core.url_guard import guard_model_url
from src.models.llm_model import LLMModel
from src.services.credential_service import (
    CredentialService,
    CredentialSource,
    ResolvedCredential,
)
from src.services.model_retirement import find_retirement

# Placeholder for the graphs' static `model=`: configurable_model replaces it on
# every call. Kept equal to the default in seeds/models.yaml (tested).
DEFAULT_MODEL = "anthropic:claude-sonnet-5-5"

# Context window, in tokens, assumed when neither the catalogue nor LangChain
# knows the model's. Ollama is asked for this much (num_ctx): left alone it may
# load a model with 4,096 tokens, and it drops what does not fit silently.
DEFAULT_CONTEXT_WINDOW = 32_768


@dataclass(kw_only=True)
class Context:
    """Runtime configuration injected into agent graphs via config.configurable."""

    model: Annotated[
        str, {"description": "LLM model as 'provider/model' or 'provider:model'."}
    ] = field(
        default="",
    )
    # Accepted for compatibility with older clients and threads, but ignored:
    # base URLs come only from admin data (see resolve_model_config).
    model_base_url: Annotated[
        str | None,
        {"description": "Ignored. Base URLs come from the model catalogue."},
    ] = field(default=None)
    # Per-assistant discriminator written by the create form to bypass Aegra's
    # UNIQUE (user_id, graph_id, config) index. Read nowhere at runtime — only
    # declared here so the dataclass accepts it when LangGraph builds context
    # from the assistant's stored config.configurable.
    client_id: str | None = field(default=None)
    # Overrides the graph's static system_prompt at runtime. Applied by the
    # dynamic_system_prompt middleware below.
    system_prompt: Annotated[
        str | None,
        {"description": "Optional system prompt that overrides the graph default."},
    ] = field(default=None)

    def __post_init__(self) -> None:
        # MODEL_BASE_URL is applied last, by resolve_model_config, so that the
        # catalogue's and the provider's base URLs take precedence over it.
        if not self.model and (env_model := os.environ.get("MODEL")):
            self.model = env_model


def _split_provider(model_id: str) -> tuple[str, str] | None:
    """Split 'provider/model' or 'provider:model' into (provider, model).

    Returns None when no separator is found (so init_chat_model can apply
    its own native parsing — which already supports 'provider:model').

    The first occurrence of '/' or ':' wins, so 'ollama/llama3:8b' parses to
    ('ollama', 'llama3:8b') — the inner ':' is preserved as part of the tag.
    """
    slash = model_id.find("/")
    colon = model_id.find(":")
    if slash < 0 and colon < 0:
        return None
    if slash >= 0 and (colon < 0 or slash < colon):
        provider, model = model_id.split("/", maxsplit=1)
    else:
        provider, model = model_id.split(":", maxsplit=1)
    return provider.strip(), model.strip()


class ModelConfig(NamedTuple):
    """Everything needed to build a chat model client for one call."""

    provider: str
    model: str
    api_key: str | None
    base_url: str | None
    source: CredentialSource
    revision: int
    context_window: int | None = None


class CatalogueEntry(NamedTuple):
    """What an admin set for an active model."""

    base_url: str | None
    context_window: int | None


class ModelNotAvailableError(Exception):
    def __init__(self, model_id: str) -> None:
        super().__init__(
            f"Model '{model_id}' is not available. "
            "An admin can add it in Admin → Models."
        )


class ModelShutDownError(Exception):
    """Replaces the provider's refusal once the announced shutdown has passed."""

    def __init__(self, model_id: str, replacement: str) -> None:
        super().__init__(
            f"Model '{model_id}' was shut down by its provider, "
            f"which suggests '{replacement}'. Pick another model."
        )


# How providers refuse a model that no longer exists.
_MODEL_GONE = frozenset({403, 404, 410})


@contextmanager
def explain_shutdown(model_id: str, cfg: ModelConfig) -> Iterator[None]:
    """Turn the provider's refusal of a retired model into ModelShutDownError.

    The call is still made: if the provider postponed the shutdown, the model
    keeps working. A custom base URL has its own schedule.
    """
    try:
        yield
    except Exception as err:
        if cfg.base_url or getattr(err, "status_code", None) not in _MODEL_GONE:
            raise
        retirement = find_retirement(model_id)
        if retirement is None or not retirement.shut_down:
            raise
        raise ModelShutDownError(model_id, retirement.replacement) from err


_CACHE_SIZE = 32
# Keyed by (provider, model, base_url, source, revision, key fingerprint,
# context window) — never by the raw key. Saving a new key bumps the revision;
# the fingerprint also covers a delete + re-add, which restarts it at 1.
_CacheKey = tuple[str, str, str | None, str, int, str, int | None]
_model_cache: OrderedDict[_CacheKey, BaseChatModel] = OrderedDict()


def _fingerprint(api_key: str | None) -> str:
    return hashlib.sha256(api_key.encode()).hexdigest()[:16] if api_key else ""


def clear_model_cache() -> None:
    _model_cache.clear()


def _load(cfg: ModelConfig) -> BaseChatModel:
    key = (
        cfg.provider,
        cfg.model,
        cfg.base_url,
        cfg.source.value,
        cfg.revision,
        _fingerprint(cfg.api_key),
        cfg.context_window,
    )
    cached = _model_cache.get(key)
    if cached is not None:
        _model_cache.move_to_end(key)
        return cached
    if cfg.provider == "fake":
        if not settings.fake_llm_enabled:
            raise ValueError("The fake provider is only available with ENV_MODE=TEST")
        from src.agent.fake_model import build  # noqa: PLC0415

        fake = build()
        _model_cache[key] = fake
        return fake
    # Checked on a cache miss only: the URL is fixed for a cached entry.
    guard_model_url(cfg.base_url, settings)
    kwargs: dict[str, Any] = {}
    if cfg.base_url:
        kwargs["base_url"] = cfg.base_url
    if cfg.api_key:
        kwargs["api_key"] = cfg.api_key
    window = cfg.context_window
    if cfg.provider == "ollama":
        window = window or DEFAULT_CONTEXT_WINDOW
        kwargs["num_ctx"] = window
    if cfg.provider:
        model = init_chat_model(cfg.model, model_provider=cfg.provider, **kwargs)
    else:
        model = init_chat_model(cfg.model, **kwargs)
    built = cast(BaseChatModel, model)
    if window:
        # Read by the summary of long conversations (src/agent/summarization.py).
        built.profile = {**(built.profile or {}), "max_input_tokens": window}
    _model_cache[key] = built
    if len(_model_cache) > _CACHE_SIZE:
        _model_cache.popitem(last=False)
    return built


async def _lookup(
    provider: str, model_id: str
) -> tuple[ResolvedCredential, CatalogueEntry | None]:
    """Resolve the provider credential and the model's active catalogue entry
    (None when it is not listed) in one session.

    Aegra runs graphs outside FastAPI's dependency injection, so we iterate
    the get_session generator directly (same pattern as src/auth/jwt.py).
    """
    from aegra_api.core.orm import get_session  # noqa: PLC0415

    async for session in get_session():
        credential = await CredentialService(session).resolve(provider)
        result = await session.execute(
            select(LLMModel.base_url, LLMModel.context_window)
            .where(LLMModel.model_id == model_id, LLMModel.is_active.is_(True))
            .limit(1)
        )
        row = result.first()
        return credential, (CatalogueEntry(*row) if row else None)
    raise RuntimeError("No database session available")  # pragma: no cover


async def resolve_model_config(ctx: Context) -> ModelConfig:
    """Build the ModelConfig for ``ctx``.

    Runs use the provider keys an admin configured, so everything that decides
    where a key is sent, and which model it pays for, comes from admin data:
    - the model must be active in the catalogue, or be the operator's MODEL;
    - base URL: the catalogue entry's ``base_url`` > the provider's base URL
      (Ollama) > ``MODEL_BASE_URL``. ``ctx.model_base_url`` is client input
      and is ignored, or any user could send the stored key to their server.
    Raises the credential service's readable errors when a key is missing or
    cannot be decrypted, and ModelNotAvailableError for other models.
    """
    parts = _split_provider(ctx.model)
    provider, model = parts if parts is not None else ("", ctx.model)
    credential, entry = await _lookup(provider, ctx.model)
    if entry is None and ctx.model != os.environ.get("MODEL", "").strip():
        raise ModelNotAvailableError(ctx.model)
    base_url = (
        (entry.base_url if entry else None)
        or credential.base_url
        or os.environ.get("MODEL_BASE_URL")
        or None
    )
    return ModelConfig(
        provider=provider,
        model=model,
        api_key=credential.api_key,
        base_url=base_url,
        source=credential.source,
        revision=credential.revision,
        context_window=entry.context_window if entry else None,
    )


async def load_selected_model(
    ctx: Context | None,
) -> tuple[ModelConfig, BaseChatModel]:
    """The model picked for this run, ready to call, and its configuration."""
    if not ctx or not ctx.model:
        raise ValueError(
            "No model configured. Set MODEL in .env or pass via config.configurable."
        )
    cfg = await resolve_model_config(ctx)
    return cfg, _load(cfg)


@wrap_model_call  # type: ignore[arg-type]
async def configurable_model(
    request: ModelRequest,
    handler: Callable[[ModelRequest], ModelResponse],
) -> ModelResponse:
    ctx: Any = request.runtime.context
    cfg, model = await load_selected_model(ctx)
    with explain_shutdown(ctx.model, cfg):
        response: ModelResponse = await handler(  # type: ignore[misc]
            request.override(model=model)
        )
    # Stamp the user-chosen model id on each AIMessage so the UI can show
    # per-message badges in the chat history. We don't overwrite a value
    # the handler may have set, and we only touch AIMessages.
    for msg in getattr(response, "result", None) or []:
        if isinstance(msg, AIMessage) and "model_id" not in msg.additional_kwargs:
            msg.additional_kwargs["model_id"] = ctx.model
    return response


@wrap_model_call  # type: ignore[arg-type]
async def dynamic_system_prompt(
    request: ModelRequest,
    handler: Callable[[ModelRequest], ModelResponse],
) -> ModelResponse:
    """Override the graph's static system_prompt with the assistant's, if any.

    Assistants are configured per-user in the UI; their ``context.system_prompt``
    flows in via ``config.configurable.system_prompt``. When set, we replace the
    request's ``system_message`` for this call only — state isn't mutated.

    Documented pattern: https://docs.langchain.com/oss/python/langchain/middleware/custom#dynamic-prompt
    """
    ctx = request.runtime.context
    prompt = getattr(ctx, "system_prompt", None) if ctx else None
    if prompt:
        return await handler(
            request.override(system_message=SystemMessage(content=prompt))
        )
    # mypy: the typed Callable[[ModelRequest], ModelResponse] hides the fact
    # that the wrap_model_call adapter returns an awaitable in async mode.
    return await handler(request)  # type: ignore[misc, no-any-return]
