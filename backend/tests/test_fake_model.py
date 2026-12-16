"""Fake LLM provider used by E2E (ENV_MODE=TEST + FAKE_LLM_ENABLED=true only)."""

from typing import Any
from unittest.mock import patch

import pytest
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

from src.agent import fake_model
from src.agent.fake_model import (
    BLOCKS_TRIGGER,
    ERROR_TRIGGER,
    FAKE_REASONING,
    FAKE_REPLY,
    SLOW_TRIGGER,
    TOOL_TRIGGER,
    build,
)
from src.agent.model import ModelConfig, _load, clear_model_cache
from src.core.settings import Settings
from src.services.credential_service import CredentialSource


def _settings(**kw: Any) -> Settings:
    base: dict[str, Any] = {"jwt_secret_key": "x" * 64, "postgres_password": "pw"}
    base.update(kw)
    return Settings(_env_file=None, **base)  # type: ignore[call-arg]


FAKE_CFG = ModelConfig("fake", "echo", "fake-valid-1", None, CredentialSource.DB, 1)


def test_streams_chunks_that_join_to_reply() -> None:
    chunks = list(build().stream([HumanMessage("hi")]))
    assert len(chunks) > 1
    assert "".join(str(c.content) for c in chunks) == FAKE_REPLY


def test_answers_every_call() -> None:
    model = build()
    assert model.invoke("one").content == FAKE_REPLY
    assert model.invoke("two").content == FAKE_REPLY


def test_replies_in_blocks_when_asked() -> None:
    """Same shape as OpenAI's Responses API: a reasoning block, then text."""
    chunks = list(build().stream([HumanMessage(f"hi, {BLOCKS_TRIGGER}")]))
    assert all(isinstance(c.content, list) for c in chunks if c.content)
    # More than one text chunk: it streams, it does not arrive in one piece.
    assert len([c for c in chunks if "text" in str(c.content)]) > 1

    whole = chunks[0]
    for chunk in chunks[1:]:
        whole += chunk
    assert whole.content_blocks[0]["type"] == "reasoning"
    assert whole.content_blocks[0]["reasoning"] == FAKE_REASONING
    assert whole.text == FAKE_REPLY


def test_the_trigger_only_counts_in_the_last_human_message() -> None:
    history = [HumanMessage(BLOCKS_TRIGGER), AIMessage("ok"), HumanMessage("hi")]
    assert build().invoke(history).content == FAKE_REPLY


def test_calls_a_tool_once_then_answers() -> None:
    asked = HumanMessage(TOOL_TRIGGER)
    chunks = list(build().stream([asked]))
    whole = chunks[0]
    for chunk in chunks[1:]:
        whole += chunk
    call = whole.tool_calls[0]
    assert (call["name"], call["args"]) == ("multiply", {"a": 6, "b": 7})

    result = ToolMessage("42", tool_call_id=call["id"])
    assert build().invoke([asked, whole, result]).content == FAKE_REPLY


def test_streams_slowly_when_asked(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(fake_model, "SLOW_DELAY", 0)
    chunks = [c for c in build().stream(SLOW_TRIGGER) if c.content]
    assert len(chunks) == fake_model.SLOW_WORDS


def test_fails_when_asked() -> None:
    with pytest.raises(RuntimeError, match="asked to fail"):
        build().invoke(ERROR_TRIGGER)


def test_accepts_tools() -> None:
    def ping() -> str:
        """Return pong."""
        return "pong"

    bound = build().bind_tools([ping])
    assert isinstance(bound.invoke("hi"), AIMessage)


def test_load_dispatches_fake_when_enabled() -> None:
    clear_model_cache()
    with patch(
        "src.agent.model.settings", _settings(env_mode="TEST", fake_llm_enabled=True)
    ):
        assert _load(FAKE_CFG).invoke("hi").content == FAKE_REPLY


def test_load_refuses_fake_when_disabled() -> None:
    clear_model_cache()
    with (
        patch("src.agent.model.settings", _settings()),
        pytest.raises(ValueError, match="only available with ENV_MODE=TEST"),
    ):
        _load(FAKE_CFG)


def test_production_refuses_fake_provider() -> None:
    with pytest.raises(ValueError, match="FAKE_LLM_ENABLED must be false"):
        _settings(
            env_mode="PRODUCTION",
            fake_llm_enabled=True,
            cookie_secure=True,
            secrets_encryption_key="AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
        )


async def test_basic_agent_graph_runs_on_fake_model() -> None:
    """The real graph + middleware stack accepts the fake (binds tools, streams)."""
    from src.agent.basic_agent.graph import graph  # noqa: PLC0415
    from src.agent.model import Context  # noqa: PLC0415

    async def fake_resolve(_ctx: Context) -> ModelConfig:
        return FAKE_CFG

    clear_model_cache()
    with (
        patch(
            "src.agent.model.settings",
            _settings(env_mode="TEST", fake_llm_enabled=True),
        ),
        patch("src.agent.model.resolve_model_config", fake_resolve),
    ):
        result = await graph.ainvoke(
            {"messages": [HumanMessage("hello")]},
            context=Context(model="fake:echo"),
        )
    assert result["messages"][-1].content == FAKE_REPLY
