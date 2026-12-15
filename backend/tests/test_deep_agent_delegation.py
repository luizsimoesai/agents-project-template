"""Delegated work (the ``task`` tool) runs on the conversation's model.

The subagent has to resolve its model the way the main agent does: credential
from the environment, then from Admin → Providers; base URL from admin data
only; checked by ``url_guard``. These run the real ``deep_agent`` graph; only
the database session and the provider's client are replaced.
"""

from typing import Any

import pytest
from langchain_core.messages import BaseMessage, HumanMessage

from src.agent import model as model_module
from src.agent.deep_agent.graph import graph
from src.agent.model import Context
from src.core.settings import settings
from src.core.url_guard import UnsafeURLError
from tests.deep_agent_doubles import (
    DELEGATE,
    SAVED_KEY,
    SELECTED,
    SUBTASK,
    PanelBackend,
)

ENV_KEY = "sk-from-the-environment-0002"


async def _ask(**context: Any) -> list[BaseMessage]:
    result = await graph.ainvoke(
        {"messages": [HumanMessage(DELEGATE)]},
        context=Context(model=SELECTED, **context),
    )
    return result["messages"]


async def test_delegation_uses_the_selected_model_and_the_saved_key(
    panel: PanelBackend,
) -> None:
    messages = await _ask(system_prompt="Assistant prompt")

    assert messages[-1].text == "Main: subagent answer"
    assert panel.asked == [DELEGATE, SUBTASK, "subagent answer"]
    # One client, shared by the main agent and the subagent.
    expected = {"model_provider": "openai", "api_key": SAVED_KEY}
    assert panel.built == [("selected-model", expected)]


async def test_delegation_prefers_the_environment_key(
    panel: PanelBackend, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", ENV_KEY)

    await _ask()

    assert SUBTASK in panel.asked
    assert {kwargs["api_key"] for _, kwargs in panel.built} == {ENV_KEY}


async def test_delegation_ignores_the_base_url_sent_by_the_client(
    panel: PanelBackend,
) -> None:
    panel.catalogue_urls = ["https://catalogue.example/v1"]

    await _ask(model_base_url="https://attacker.example/v1")

    assert SUBTASK in panel.asked
    urls = {kwargs["base_url"] for _, kwargs in panel.built}
    assert urls == {"https://catalogue.example/v1"}


async def test_delegation_goes_through_the_url_guard(
    panel: PanelBackend, monkeypatch: pytest.MonkeyPatch
) -> None:
    production = settings.model_copy(update={"env_mode": "PRODUCTION"})
    monkeypatch.setattr(model_module, "settings", production)
    # The entry changes between the main agent's call and the subagent's, so
    # only the subagent's own check can refuse it.
    # The main agent looks the entry up twice (summary check, then the call).
    panel.catalogue_urls = [None, None, "http://127.0.0.1:9/v1"]

    with pytest.raises(UnsafeURLError):
        await _ask()

    assert panel.asked == [DELEGATE]
