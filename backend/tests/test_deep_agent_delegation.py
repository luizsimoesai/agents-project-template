"""Delegated work (the ``task`` tool) runs on the conversation's model.

The subagent has to resolve its model the way the main agent does: credential
from the environment, then from Admin → Providers; base URL from admin data
only; checked by ``url_guard``. These run the real ``deep_agent`` graph; only
the database session and the provider's client are replaced.
"""

import base64
from collections.abc import AsyncIterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import pytest
from langchain_anthropic import ChatAnthropic
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from pydantic import SecretStr

from src.agent import model as model_module
from src.agent.deep_agent.graph import graph
from src.agent.model import Context, clear_model_cache
from src.core.crypto import encrypt, load_master_key, provider_aad
from src.core.settings import settings
from src.core.url_guard import UnsafeURLError
from src.models.provider_credential import ProviderCredential

MASTER_KEY = base64.b64encode(b"\x07" * 32).decode()
SAVED_KEY = "sk-saved-in-the-panel-0001"
ENV_KEY = "sk-from-the-environment-0002"
SELECTED = "openai:selected-model"
SUBTASK = "Look this up for me"


class _Provider(BaseChatModel):
    """Delegates once, then answers. Keeps the last message of every call."""

    calls: Any  # Any: pydantic would copy a list, and the tests read this one.

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools: Any, **kwargs: Any) -> Any:
        return self

    def _generate(
        self, messages: list[BaseMessage], *args: Any, **kwargs: Any
    ) -> ChatResult:
        last = messages[-1]
        self.calls.append(last.text)
        if isinstance(last, ToolMessage):
            reply = AIMessage(f"Main: {last.text}")
        elif last.text == SUBTASK:
            reply = AIMessage("subagent answer")
        else:
            args_ = {"description": SUBTASK, "subagent_type": "general-purpose"}
            call = {"name": "task", "args": args_, "id": "call_1"}
            reply = AIMessage("", tool_calls=[call])
        return ChatResult(generations=[ChatGeneration(message=reply)])


class _Backend:
    """What an admin saved, and every client built from it."""

    def __init__(self) -> None:
        self.catalogue_urls: list[str | None] = [None]
        self.built: list[tuple[str, dict[str, Any]]] = []
        self.calls: list[str] = []

    async def get(self, _model: type, provider: str) -> ProviderCredential | None:
        if provider != "openai":
            return None
        row = ProviderCredential(provider=provider)  # type: ignore[call-arg]
        row.revision = 1
        row.encrypted_api_key = encrypt(
            SAVED_KEY,
            aad=provider_aad(provider),
            key=load_master_key(MASTER_KEY),
        )
        return row

    async def execute(self, _stmt: object) -> SimpleNamespace:
        url = self.catalogue_urls[0]
        if len(self.catalogue_urls) > 1:
            self.catalogue_urls.pop(0)
        return SimpleNamespace(first=lambda: (url,))

    def build(self, model: str, **kwargs: Any) -> _Provider:
        self.built.append((model, kwargs))
        return _Provider(calls=self.calls)


@pytest.fixture
def backend(monkeypatch: pytest.MonkeyPatch) -> Any:
    fake = _Backend()

    async def get_session() -> AsyncIterator[_Backend]:
        yield fake

    for var in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "MODEL", "MODEL_BASE_URL"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr("aegra_api.core.orm.get_session", get_session)
    monkeypatch.setattr(model_module, "init_chat_model", fake.build)
    monkeypatch.setattr(settings, "secrets_encryption_key", SecretStr(MASTER_KEY))
    # The graph's static model must never be called (nor reach the network).
    static = MagicMock(side_effect=AssertionError("the static model was called"))
    monkeypatch.setattr(ChatAnthropic, "_agenerate", static)
    monkeypatch.setattr(ChatAnthropic, "_astream", static)
    clear_model_cache()
    yield fake
    clear_model_cache()


async def _ask(**context: Any) -> list[BaseMessage]:
    result = await graph.ainvoke(
        {"messages": [HumanMessage("Please delegate")]},
        context=Context(model=SELECTED, **context),
    )
    return result["messages"]


async def test_delegation_uses_the_selected_model_and_the_saved_key(
    backend: _Backend,
) -> None:
    messages = await _ask(system_prompt="Assistant prompt")

    assert messages[-1].text == "Main: subagent answer"
    assert backend.calls == ["Please delegate", SUBTASK, "subagent answer"]
    # One client, shared by the main agent and the subagent.
    expected = {"model_provider": "openai", "api_key": SAVED_KEY}
    assert backend.built == [("selected-model", expected)]


async def test_delegation_prefers_the_environment_key(
    backend: _Backend, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", ENV_KEY)

    await _ask()

    assert SUBTASK in backend.calls
    assert {kwargs["api_key"] for _, kwargs in backend.built} == {ENV_KEY}


async def test_delegation_ignores_the_base_url_sent_by_the_client(
    backend: _Backend,
) -> None:
    backend.catalogue_urls = ["https://catalogue.example/v1"]

    await _ask(model_base_url="https://attacker.example/v1")

    assert SUBTASK in backend.calls
    urls = {kwargs["base_url"] for _, kwargs in backend.built}
    assert urls == {"https://catalogue.example/v1"}


async def test_delegation_goes_through_the_url_guard(
    backend: _Backend, monkeypatch: pytest.MonkeyPatch
) -> None:
    production = settings.model_copy(update={"env_mode": "PRODUCTION"})
    monkeypatch.setattr(model_module, "settings", production)
    # The entry changes between the main agent's call and the subagent's, so
    # only the subagent's own check can refuse it.
    backend.catalogue_urls = [None, "http://127.0.0.1:9/v1"]

    with pytest.raises(UnsafeURLError):
        await _ask()

    assert backend.calls == ["Please delegate"]
