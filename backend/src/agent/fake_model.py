"""Deterministic chat model for end-to-end tests.

Only reachable when ``FAKE_LLM_ENABLED=true``, which Settings refuses outside
``ENV_MODE=TEST``. It accepts tools, so the real agent graphs can run on it,
and always streams the same reply, word by word. The last human message picks
the format:

- default: plain text;
- ``BLOCKS_TRIGGER``: a reasoning block followed by text blocks, the shape
  OpenAI's Responses API produces (what GPT-6 uses with tools).
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator, Sequence
from typing import Any

from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel, LanguageModelInput
from langchain_core.language_models.chat_models import generate_from_stream
from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage, HumanMessage
from langchain_core.outputs import ChatGenerationChunk, ChatResult
from langchain_core.runnables import Runnable
from langchain_core.tools import BaseTool

FAKE_REPLY = "Hello from the fake model."
FAKE_REASONING = "The user said hello, so a greeting fits."
BLOCKS_TRIGGER = "reply in blocks"

_Content = str | list[str | dict[str, Any]]


def _words(text: str) -> list[str]:
    return re.findall(r"\S+\s*", text)


def _last_human_text(messages: Sequence[BaseMessage]) -> str:
    for message in reversed(messages):
        if isinstance(message, HumanMessage):
            return str(message.text)
    return ""


def _reply_in_blocks() -> Iterator[_Content]:
    # Chunks with the same "index" are merged into one block.
    for word in _words(FAKE_REASONING):
        summary = {"index": 0, "type": "summary_text", "text": word}
        yield [{"type": "reasoning", "summary": [summary], "index": 0}]
    for word in _words(FAKE_REPLY):
        yield [{"type": "text", "text": word, "index": 1}]


class _FakeChatModel(BaseChatModel):
    @property
    def _llm_type(self) -> str:
        return "fake"

    def bind_tools(
        self,
        tools: Sequence[dict[str, Any] | type | Callable[..., Any] | BaseTool],
        *,
        tool_choice: str | None = None,
        **kwargs: Any,
    ) -> Runnable[LanguageModelInput, AIMessage]:
        return self

    def _stream(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> Iterator[ChatGenerationChunk]:
        parts: Iterator[_Content] = iter(_words(FAKE_REPLY))
        if BLOCKS_TRIGGER in _last_human_text(messages):
            parts = _reply_in_blocks()
        for content in parts:
            chunk = ChatGenerationChunk(message=AIMessageChunk(content=content))
            if run_manager:
                run_manager.on_llm_new_token(chunk.text, chunk=chunk)
            yield chunk

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        return generate_from_stream(self._stream(messages, stop, run_manager))


def build() -> BaseChatModel:
    return _FakeChatModel()
