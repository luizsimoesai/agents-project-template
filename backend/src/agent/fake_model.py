"""Deterministic chat model for end-to-end tests.

Only reachable when ``FAKE_LLM_ENABLED=true``, which Settings refuses outside
``ENV_MODE=TEST``. It always streams the same reply, token by token, and
accepts (but never calls) tools so the real agent graphs can run on it.
"""

from __future__ import annotations

import itertools
from collections.abc import Callable, Sequence
from typing import Any

from langchain_core.language_models import BaseChatModel, LanguageModelInput
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from langchain_core.runnables import Runnable
from langchain_core.tools import BaseTool

FAKE_REPLY = "Hello from the fake model."


class _FakeChatModel(GenericFakeChatModel):
    def bind_tools(
        self,
        tools: Sequence[dict[str, Any] | type | Callable[..., Any] | BaseTool],
        *,
        tool_choice: str | None = None,
        **kwargs: Any,
    ) -> Runnable[LanguageModelInput, AIMessage]:
        return self


def build() -> BaseChatModel:
    return _FakeChatModel(messages=iter(itertools.repeat(AIMessage(FAKE_REPLY))))
