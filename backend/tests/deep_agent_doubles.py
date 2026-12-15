"""Doubles for running the real ``deep_agent`` graph without a provider.

``PanelBackend`` holds what an admin saved (a key in Admin → Providers, a
catalogue entry) and every client built from it. The provider's client is
scripted; the graph's static Anthropic model fails the test if it is called.
"""

import base64
from collections.abc import AsyncIterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import pytest
from langchain_anthropic import ChatAnthropic
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from pydantic import SecretStr

from src.agent import model as model_module
from src.agent.model import clear_model_cache
from src.core.crypto import encrypt, load_master_key, provider_aad
from src.core.settings import settings
from src.models.provider_credential import ProviderCredential

MASTER_KEY = base64.b64encode(b"\x07" * 32).decode()
SAVED_KEY = "sk-saved-in-the-panel-0001"
SELECTED = "openai:selected-model"
DELEGATE = "Please delegate"
SUBTASK = "Look this up for me"
SUMMARY = "SUMMARY-OF-THE-OLD-MESSAGES"


class ScriptedProvider(BaseChatModel):
    """Delegates when told to, summarizes when asked to, else answers."""

    calls: Any  # Any: pydantic would copy a list, and the tests read this one.

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools: Any, **kwargs: Any) -> Any:
        return self

    def _generate(
        self, messages: list[BaseMessage], *args: Any, **kwargs: Any
    ) -> ChatResult:
        self.calls.append(messages)
        last = messages[-1]
        if isinstance(last, ToolMessage):
            reply = AIMessage(f"Main: {last.text}")
        elif last.text == SUBTASK:
            reply = AIMessage("subagent answer")
        elif last.text == DELEGATE:
            args_ = {"description": SUBTASK, "subagent_type": "general-purpose"}
            call = {"name": "task", "args": args_, "id": "call_1"}
            reply = AIMessage("", tool_calls=[call])
        elif "summar" in last.text.lower():
            reply = AIMessage(SUMMARY)
        else:
            reply = AIMessage("answer")
        return ChatResult(generations=[ChatGeneration(message=reply)])


class PanelBackend:
    def __init__(self) -> None:
        self.catalogue_urls: list[str | None] = [None]
        # What LangChain reports for the model, and what the admin set.
        self.window: int | None = None
        self.catalogue_window: int | None = None
        self.built: list[tuple[str, dict[str, Any]]] = []
        self.calls: list[list[BaseMessage]] = []

    @property
    def asked(self) -> list[str]:
        """The last message of every call the provider received."""
        return [messages[-1].text for messages in self.calls]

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
        return SimpleNamespace(first=lambda: (url, self.catalogue_window))

    def build(self, model: str, **kwargs: Any) -> ScriptedProvider:
        self.built.append((model, kwargs))
        profile = {"max_input_tokens": self.window} if self.window else None
        return ScriptedProvider(calls=self.calls, profile=profile)


@pytest.fixture
def panel(monkeypatch: pytest.MonkeyPatch) -> Any:
    fake = PanelBackend()

    async def get_session() -> AsyncIterator[PanelBackend]:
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
