"""Long ``deep_agent`` conversations are summarized by the conversation's model.

DeepAgents configures its summary from the graph's static model: that model
would write it, and its window would decide when. These run the real graph
with no key in the environment and one saved in Admin → Providers.
"""

from typing import Any

import pytest
from langchain_core.messages import AIMessage, AnyMessage, HumanMessage
from langchain_core.messages.utils import count_tokens_approximately

from src.agent import model as model_module
from src.agent import summarization
from src.agent.deep_agent.graph import graph
from src.agent.model import DEFAULT_CONTEXT_WINDOW, Context
from src.core.settings import settings
from src.core.url_guard import UnsafeURLError
from tests.deep_agent_doubles import (
    DELEGATE,
    SAVED_KEY,
    SELECTED,
    SUMMARY,
    PanelBackend,
    ScriptedProvider,
)

SMALL_WINDOW = 16_000
LARGE_WINDOW = 1_000_000


def _history(tokens: int) -> list[AnyMessage]:
    """A conversation of about ``tokens`` tokens, in turns of about 1,000."""
    turn: list[AnyMessage] = []
    for i in range(tokens // 1000):
        turn += [HumanMessage(f"{i} " + "word " * 780), AIMessage("ok")]
    return turn


async def _ask(
    history: list[AnyMessage], model: str = SELECTED, **context: Any
) -> dict[str, Any]:
    return await graph.ainvoke(
        {"messages": [*history, HumanMessage("And now?")]},
        context=Context(model=model, **context),
    )


async def test_summarizes_before_the_selected_models_limit(
    panel: PanelBackend,
) -> None:
    panel.window = SMALL_WINDOW
    history = _history(SMALL_WINDOW - 1000)

    result = await _ask(history)

    assert result["messages"][-1].text == "answer"
    summary_call, answer_call = panel.calls
    assert "summar" in summary_call[-1].text.lower()
    # The answer was written from the summary, not from the whole history.
    assert any(SUMMARY in message.text for message in answer_call)
    assert len(answer_call) < len(history) / 2
    assert all(count_tokens_approximately(c) < SMALL_WINDOW for c in panel.calls)
    # Same model and saved key for both.
    expected = {"model_provider": "openai", "api_key": SAVED_KEY}
    assert panel.built == [("selected-model", expected)]


@pytest.mark.parametrize(
    ("window", "tokens", "summarized"),
    [
        (SMALL_WINDOW, 5_000, False),
        (LARGE_WINDOW, 100_000, False),
        (LARGE_WINDOW, 900_000, True),
        # Unknown limit (a proxy, a model too new): the conservative fallback.
        (None, 15_000, False),
        (None, DEFAULT_CONTEXT_WINDOW - 2_000, True),
    ],
)
async def test_the_trigger_follows_the_models_window(
    panel: PanelBackend,
    window: int | None,
    tokens: int,
    summarized: bool,
) -> None:
    panel.window = window

    await _ask(_history(tokens))

    assert (len(panel.calls) == 2) is summarized  # noqa: PLR2004


async def test_a_summary_is_reused_by_the_next_turn(
    panel: PanelBackend,
) -> None:
    from langgraph.checkpoint.memory import InMemorySaver  # noqa: PLC0415

    panel.window = SMALL_WINDOW
    saved = graph.copy(update={"checkpointer": InMemorySaver()})
    config: Any = {"configurable": {"thread_id": "t1"}}
    context = Context(model=SELECTED)
    history = [*_history(SMALL_WINDOW - 1000), HumanMessage("And now?")]
    first = await saved.ainvoke({"messages": history}, config, context=context)
    # The chat still has every message.
    assert len(first["messages"]) == len(history) + 1
    panel.calls.clear()

    await saved.ainvoke({"messages": [HumanMessage("Next")]}, config, context=context)

    (call,) = panel.calls
    assert any(SUMMARY in message.text for message in call)


async def test_the_summary_goes_through_the_url_guard(
    panel: PanelBackend,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    production = settings.model_copy(update={"env_mode": "PRODUCTION"})
    monkeypatch.setattr(model_module, "settings", production)
    panel.catalogue_urls = ["http://127.0.0.1:9/v1"]
    panel.window = SMALL_WINDOW

    with pytest.raises(UnsafeURLError):
        await _ask(_history(SMALL_WINDOW - 1000))

    assert panel.calls == []


async def test_the_summary_ignores_the_base_url_sent_by_the_client(
    panel: PanelBackend,
) -> None:
    panel.window = SMALL_WINDOW

    history = _history(SMALL_WINDOW - 1000)
    await _ask(history, model_base_url="https://attacker.example/v1")

    assert len(panel.calls) == 2  # noqa: PLR2004
    assert all("base_url" not in kwargs for _, kwargs in panel.built)


async def test_the_subagent_is_configured_from_the_selected_model_too(
    panel: PanelBackend,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    used: list[Any] = []
    real = summarization.create_summarization_middleware

    def spy(model: Any, backend: Any) -> Any:
        used.append(model)
        return real(model, backend)

    monkeypatch.setattr(summarization, "create_summarization_middleware", spy)
    panel.window = SMALL_WINDOW

    await graph.ainvoke(
        {"messages": [HumanMessage(DELEGATE)]}, context=Context(model=SELECTED)
    )

    # Main agent, subagent, main agent again.
    assert len(used) == 3  # noqa: PLR2004
    assert all(isinstance(model, ScriptedProvider) for model in used)


@pytest.mark.parametrize(
    ("catalogue_window", "num_ctx"),
    [(None, DEFAULT_CONTEXT_WINDOW), (SMALL_WINDOW, SMALL_WINDOW)],
)
async def test_ollama_gets_the_window_the_summary_uses(
    panel: PanelBackend, catalogue_window: int | None, num_ctx: int
) -> None:
    panel.catalogue_window = catalogue_window

    await _ask(_history(num_ctx - 2000), model="ollama:qwen")

    assert len(panel.calls) == 2  # noqa: PLR2004
    assert all(count_tokens_approximately(c) < num_ctx for c in panel.calls)
    assert [kwargs["num_ctx"] for _, kwargs in panel.built] == [num_ctx]


async def test_the_catalogue_window_wins_over_the_reported_one(
    panel: PanelBackend,
) -> None:
    panel.window = LARGE_WINDOW
    panel.catalogue_window = SMALL_WINDOW

    await _ask(_history(SMALL_WINDOW - 1000))

    assert len(panel.calls) == 2  # noqa: PLR2004
    # Only Ollama takes num_ctx.
    assert all("num_ctx" not in kwargs for _, kwargs in panel.built)
