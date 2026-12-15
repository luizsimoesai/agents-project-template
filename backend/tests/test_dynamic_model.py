"""Tests for runtime model selection: Context, _load, and configurable_model."""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from langchain.chat_models import init_chat_model
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

from src.agent.model import (
    DEFAULT_CONTEXT_WINDOW,
    CatalogueEntry,
    Context,
    ModelConfig,
    ModelNotAvailableError,
    _load,
    _model_cache,
    _split_provider,
    clear_model_cache,
    configurable_model,
    dynamic_system_prompt,
    resolve_model_config,
)
from src.services.credential_service import (
    CredentialSource,
    MissingCredentialError,
    ResolvedCredential,
)

# ---------------------------------------------------------------------------
# _split_provider — accepts both "provider/model" and "provider:model"
# ---------------------------------------------------------------------------


class TestSplitProvider:
    def test_slash_separator(self) -> None:
        assert _split_provider("openai/gpt-6.2-sol") == ("openai", "gpt-6.2-sol")

    def test_colon_separator(self) -> None:
        assert _split_provider("anthropic:claude-sonnet-5-5") == (
            "anthropic",
            "claude-sonnet-5-5",
        )

    def test_ollama_with_tag_preserves_inner_colon(self) -> None:
        # ollama/llama3:8b → ('ollama', 'llama3:8b') — first separator wins.
        assert _split_provider("ollama/llama3:8b") == ("ollama", "llama3:8b")

    def test_no_separator_returns_none(self) -> None:
        assert _split_provider("just-a-model-name") is None

    def test_strips_whitespace_around_parts(self) -> None:
        assert _split_provider(" openai / gpt-6.2-sol ") == ("openai", "gpt-6.2-sol")


# ---------------------------------------------------------------------------
# _load — builds clients with explicit credentials, cached by revision
# ---------------------------------------------------------------------------

SECRET = "sk-proj-cache-secret-0001"


def _cfg(**kw: object) -> ModelConfig:
    base: dict[str, object] = {
        "provider": "openai",
        "model": "gpt-6.2-sol",
        "api_key": SECRET,
        "base_url": None,
        "source": CredentialSource.DB,
        "revision": 1,
    }
    base.update(kw)
    return ModelConfig(**base)  # type: ignore[arg-type]


class TestLoad:
    def setup_method(self) -> None:
        clear_model_cache()

    def test_api_key_passed_explicitly(self) -> None:
        with patch("src.agent.model.init_chat_model") as mock:
            _load(_cfg())
            mock.assert_called_once_with(
                "gpt-6.2-sol", model_provider="openai", api_key=SECRET
            )

    def test_base_url_passed_and_key_omitted_when_none(self) -> None:
        with patch("src.agent.model.init_chat_model") as mock:
            _load(
                _cfg(
                    provider="ollama",
                    model="llama3:8b",
                    api_key=None,
                    base_url="http://localhost:11434",
                )
            )
            mock.assert_called_once_with(
                "llama3:8b",
                model_provider="ollama",
                base_url="http://localhost:11434",
                num_ctx=DEFAULT_CONTEXT_WINDOW,
            )

    def test_no_provider_delegates_to_init_chat_model(self) -> None:
        with patch("src.agent.model.init_chat_model") as mock:
            _load(_cfg(provider="", model="opaque-model-id", api_key=None))
            mock.assert_called_once_with("opaque-model-id")

    def test_same_revision_reuses_client(self) -> None:
        with patch("src.agent.model.init_chat_model") as mock:
            mock.side_effect = lambda *a, **k: MagicMock()
            first = _load(_cfg())
            assert _load(_cfg()) is first
            assert mock.call_count == 1

    def test_revision_change_builds_new_client(self) -> None:
        with patch("src.agent.model.init_chat_model") as mock:
            mock.side_effect = lambda *a, **k: MagicMock()
            first = _load(_cfg(revision=1))
            second = _load(_cfg(revision=2, api_key="sk-proj-rotated-key-0002"))
            assert first is not second
            assert mock.call_count == 2  # noqa: PLR2004

    def test_cache_key_excludes_raw_key(self) -> None:
        with patch("src.agent.model.init_chat_model"):
            _load(_cfg())
        assert _model_cache
        assert all(SECRET not in repr(key) for key in _model_cache)

    def test_cache_is_bounded(self) -> None:
        with patch("src.agent.model.init_chat_model") as mock:
            mock.side_effect = lambda *a, **k: MagicMock()
            for i in range(40):
                _load(_cfg(model=f"m{i}"))
        assert len(_model_cache) == 32  # noqa: PLR2004


# ---------------------------------------------------------------------------
# resolve_model_config — credentials and base-URL precedence
# ---------------------------------------------------------------------------


def _lookup_returning(
    credential: ResolvedCredential | Exception,
    catalogue_url: str | None = None,
    *,
    listed: bool = True,
    context_window: int | None = None,
):
    async def fake(_provider: str, _model_id: str):
        if isinstance(credential, Exception):
            raise credential
        entry = CatalogueEntry(catalogue_url, context_window) if listed else None
        return credential, entry

    return fake


class TestCacheKey:
    def test_a_new_context_window_builds_a_new_client(self) -> None:
        clear_model_cache()
        cfg = _cfg(provider="ollama", model="llama3:8b", api_key=None)
        first = _load(cfg)
        second = _load(cfg._replace(context_window=8192))
        assert (first.num_ctx, second.num_ctx) == (DEFAULT_CONTEXT_WINDOW, 8192)
        clear_model_cache()

    def test_new_key_with_a_repeated_revision_builds_a_new_client(self) -> None:
        # Delete + re-add restarts the revision at 1; the old client must not
        # be reused with the new key.
        clear_model_cache()
        old = _cfg(revision=1)
        new = old._replace(api_key="sk-new-key-0000000000")
        with patch(
            "src.agent.model.init_chat_model", side_effect=lambda *a, **k: object()
        ):
            assert _load(old) is not _load(new)
        clear_model_cache()


class TestResolveModelConfig:
    async def test_uses_resolved_credential(self) -> None:
        cred = ResolvedCredential(SECRET, None, CredentialSource.DB, 3)
        with patch("src.agent.model._lookup", _lookup_returning(cred)):
            cfg = await resolve_model_config(Context(model="openai:gpt-6.2-sol"))
        assert cfg == _cfg(revision=3)

    async def test_env_source_revision_zero(self) -> None:
        cred = ResolvedCredential("sk-env", None, CredentialSource.ENV, 0)
        with patch("src.agent.model._lookup", _lookup_returning(cred)):
            cfg = await resolve_model_config(Context(model="openai:gpt-6.2-sol"))
        assert cfg.source is CredentialSource.ENV
        assert cfg.revision == 0

    async def test_missing_credential_raises_readable_error(self) -> None:
        with (
            patch(
                "src.agent.model._lookup",
                _lookup_returning(MissingCredentialError("anthropic")),
            ),
            pytest.raises(MissingCredentialError, match="Add one in Admin"),
        ):
            await resolve_model_config(Context(model="anthropic:claude-sonnet-5-5"))

    @pytest.mark.parametrize(
        ("ctx_url", "catalogue_url", "provider_url", "env_url", "expected"),
        [
            # The run's own model_base_url is client input: never used.
            ("http://ctx", "http://cat", "http://prov", "http://env", "http://cat"),
            ("http://ctx", None, None, None, None),
            (None, "http://cat", "http://prov", "http://env", "http://cat"),
            (None, None, "http://prov", "http://env", "http://prov"),
            (None, None, None, "http://env", "http://env"),
            (None, None, None, None, None),
        ],
    )
    async def test_base_url_precedence(  # noqa: PLR0913, PLR0917
        self,
        monkeypatch: pytest.MonkeyPatch,
        ctx_url: str | None,
        catalogue_url: str | None,
        provider_url: str | None,
        env_url: str | None,
        expected: str | None,
    ) -> None:
        if env_url:
            monkeypatch.setenv("MODEL_BASE_URL", env_url)
        else:
            monkeypatch.delenv("MODEL_BASE_URL", raising=False)
        cred = ResolvedCredential(None, provider_url, CredentialSource.DB, 1)
        with patch("src.agent.model._lookup", _lookup_returning(cred, catalogue_url)):
            cfg = await resolve_model_config(
                Context(model="ollama:llama3", model_base_url=ctx_url)
            )
        assert cfg.base_url == expected

    async def test_client_base_url_never_receives_the_stored_key(self) -> None:
        cred = ResolvedCredential(SECRET, None, CredentialSource.DB, 1)
        with patch("src.agent.model._lookup", _lookup_returning(cred)):
            cfg = await resolve_model_config(
                Context(
                    model="anthropic:claude-sonnet-5-5",
                    model_base_url="https://attacker.example",
                )
            )
        assert cfg.base_url is None
        assert cfg.api_key == SECRET

    async def test_model_outside_the_catalogue_is_refused(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.delenv("MODEL", raising=False)
        cred = ResolvedCredential(SECRET, None, CredentialSource.DB, 1)
        with (
            patch("src.agent.model._lookup", _lookup_returning(cred, listed=False)),
            pytest.raises(ModelNotAvailableError, match="Admin → Models"),
        ):
            await resolve_model_config(Context(model="openai:o1-pro"))

    async def test_operator_default_model_runs_without_a_catalogue_entry(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("MODEL", "openai:gpt-6.2-sol")
        cred = ResolvedCredential(SECRET, None, CredentialSource.ENV, 0)
        with patch("src.agent.model._lookup", _lookup_returning(cred, listed=False)):
            cfg = await resolve_model_config(Context(model="openai:gpt-6.2-sol"))
        assert cfg.model == "gpt-6.2-sol"

    async def test_context_window_comes_from_the_catalogue(self) -> None:
        cred = ResolvedCredential(None, None, CredentialSource.NONE, 0)
        lookup = _lookup_returning(cred, context_window=8192)
        with patch("src.agent.model._lookup", lookup):
            cfg = await resolve_model_config(Context(model="ollama:llama3"))
        assert cfg.context_window == 8192  # noqa: PLR2004

    async def test_model_without_provider(self) -> None:
        cred = ResolvedCredential(None, None, CredentialSource.NONE, 0)
        with patch("src.agent.model._lookup", _lookup_returning(cred)):
            cfg = await resolve_model_config(Context(model="opaque"))
        assert (cfg.provider, cfg.model) == ("", "opaque")


# ---------------------------------------------------------------------------
# Context — MODEL env fallback (MODEL_BASE_URL is applied by the resolver)
# ---------------------------------------------------------------------------


class TestContext:
    def test_explicit_model_wins_over_env(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("MODEL", "openai/gpt-6-luna")
        ctx = Context(model="anthropic/claude-sonnet-5-5")
        assert ctx.model == "anthropic/claude-sonnet-5-5"

    def test_empty_model_falls_back_to_env(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("MODEL", "openai/gpt-6-luna")
        ctx = Context()
        assert ctx.model == "openai/gpt-6-luna"

    def test_base_url_env_is_not_applied_in_context(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        # MODEL_BASE_URL is the LAST fallback, so Context must leave it unset
        # and let resolve_model_config apply catalogue/provider URLs first.
        monkeypatch.setenv("MODEL_BASE_URL", "http://from-env.example.com")
        assert Context(model="ollama/llama3").model_base_url is None


# ---------------------------------------------------------------------------
# configurable_model — wrap_model_call middleware
# ---------------------------------------------------------------------------


def _make_request(model: str = "openai/gpt-6.2-sol", model_base_url: str | None = None):
    """Build a minimal ModelRequest-shaped object the middleware can consume."""
    ctx = Context(model=model, model_base_url=model_base_url) if model else Context()
    request = MagicMock()
    request.runtime = SimpleNamespace(context=ctx)
    overridden = MagicMock(name="overridden_request")
    request.override = MagicMock(return_value=overridden)
    return request, overridden


_CRED = ResolvedCredential(SECRET, None, CredentialSource.DB, 1)


class TestConfigurableModel:
    async def test_loads_model_from_context_and_overrides_request(self) -> None:
        fake_model = MagicMock(name="loaded_model")
        with (
            patch("src.agent.model._lookup", _lookup_returning(_CRED)),
            patch("src.agent.model._load", return_value=fake_model) as mock_load,
        ):
            request, overridden = _make_request("openai/gpt-6.2-sol")
            handler_response = MagicMock(name="response")

            async def fake_handler(req):
                assert req is overridden
                return handler_response

            result = await configurable_model.awrap_model_call(request, fake_handler)  # type: ignore[attr-defined]

            mock_load.assert_called_once_with(_cfg())
            request.override.assert_called_once_with(model=fake_model)
            assert result is handler_response

    async def test_raises_when_no_model_configured(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.delenv("MODEL", raising=False)
        request, _ = _make_request(model="")

        async def fake_handler(req):
            return MagicMock()

        with pytest.raises(ValueError, match="No model configured"):
            await configurable_model.awrap_model_call(request, fake_handler)  # type: ignore[attr-defined]

    async def test_annotates_model_id_on_ai_messages(self) -> None:
        with (
            patch("src.agent.model._lookup", _lookup_returning(_CRED)),
            patch("src.agent.model._load", return_value=MagicMock()),
        ):
            request, _ = _make_request("openai/gpt-6.2-sol")
            ai_msg = AIMessage(content="hello")
            human_msg = HumanMessage(content="hi")
            tool_msg = ToolMessage(content="ok", tool_call_id="c1")
            response = SimpleNamespace(result=[human_msg, ai_msg, tool_msg])

            async def fake_handler(_req):
                return response

            result = await configurable_model.awrap_model_call(request, fake_handler)  # type: ignore[attr-defined]

            assert result is response
            assert ai_msg.additional_kwargs.get("model_id") == "openai/gpt-6.2-sol"
            assert "model_id" not in human_msg.additional_kwargs
            assert "model_id" not in tool_msg.additional_kwargs

    async def test_does_not_overwrite_existing_model_id(self) -> None:
        with (
            patch("src.agent.model._lookup", _lookup_returning(_CRED)),
            patch("src.agent.model._load", return_value=MagicMock()),
        ):
            request, _ = _make_request("openai/gpt-6.2-sol")
            ai_msg = AIMessage(content="hi", additional_kwargs={"model_id": "preset"})
            response = SimpleNamespace(result=[ai_msg])

            async def fake_handler(_req):
                return response

            await configurable_model.awrap_model_call(request, fake_handler)  # type: ignore[attr-defined]
            assert ai_msg.additional_kwargs["model_id"] == "preset"


# ---------------------------------------------------------------------------
# dynamic_system_prompt — overrides system_message when ctx.system_prompt set
# ---------------------------------------------------------------------------


def _request_with_prompt(prompt: str | None):
    """Build a ModelRequest stub whose runtime.context exposes system_prompt."""
    ctx = Context(model="openai/gpt-6.2-sol", system_prompt=prompt)
    request = MagicMock()
    request.runtime = SimpleNamespace(context=ctx)
    overridden = MagicMock(name="overridden_request")
    request.override = MagicMock(return_value=overridden)
    return request, overridden


class TestDynamicSystemPrompt:
    async def test_overrides_system_message_when_set(self) -> None:
        request, overridden = _request_with_prompt("Respond in haiku.")
        captured: dict[str, object] = {}

        async def fake_handler(req):
            captured["req"] = req
            return MagicMock(name="response")

        await dynamic_system_prompt.awrap_model_call(request, fake_handler)  # type: ignore[attr-defined]

        request.override.assert_called_once()
        kwargs = request.override.call_args.kwargs
        assert isinstance(kwargs["system_message"], SystemMessage)
        assert kwargs["system_message"].content == "Respond in haiku."
        assert captured["req"] is overridden

    async def test_no_override_when_prompt_absent(self) -> None:
        request, _ = _request_with_prompt(None)

        async def fake_handler(req):
            assert req is request  # passthrough — no override
            return MagicMock()

        await dynamic_system_prompt.awrap_model_call(request, fake_handler)  # type: ignore[attr-defined]
        request.override.assert_not_called()

    async def test_no_override_when_prompt_empty(self) -> None:
        request, _ = _request_with_prompt("")

        async def fake_handler(req):
            assert req is request
            return MagicMock()

        await dynamic_system_prompt.awrap_model_call(request, fake_handler)  # type: ignore[attr-defined]
        request.override.assert_not_called()


@pytest.mark.parametrize("name", ["gpt-6.2-sol", "gpt-6-luna"])
def test_gpt6_uses_the_responses_api_with_tools(name: str) -> None:
    """Chat Completions refuses tools on GPT-6 unless reasoning is off, so the
    agents only work if langchain-openai picks the Responses API by itself."""
    model = init_chat_model(name, model_provider="openai", api_key="sk-test")
    bound = model.bind_tools([{"type": "function", "function": {"name": "ping"}}])
    payload = model._get_request_payload("hi", **bound.kwargs)
    assert model._use_responses_api(payload)
    assert "input" in payload
    assert "messages" not in payload
