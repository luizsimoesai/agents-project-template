"""Deterministic chat model for end-to-end tests.

Only reachable when ``FAKE_LLM_ENABLED=true``, which Settings refuses outside
``ENV_MODE=TEST``. It accepts tools, so the real agent graphs can run on it,
and always streams the same reply, word by word. The last human message picks
the format:

- default: plain text;
- ``BLOCKS_TRIGGER``: a reasoning block followed by text blocks, the shape
  OpenAI's Responses API produces (what GPT-6 uses with tools);
- a key of ``TOOL_CALLS``: calls that tool first, then answers;
- ``SLOW_TRIGGER``: a long reply, slow enough to be stopped;
- ``ERROR_TRIGGER``: fails without answering.
"""

from __future__ import annotations

import json
import re
import time
import uuid
from collections.abc import Callable, Iterator, Sequence
from typing import Any

from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel, LanguageModelInput
from langchain_core.language_models.chat_models import generate_from_stream
from langchain_core.messages import (
    AIMessage,
    AIMessageChunk,
    BaseMessage,
    HumanMessage,
    ToolMessage,
)
from langchain_core.messages.tool import tool_call_chunk
from langchain_core.outputs import ChatGenerationChunk, ChatResult
from langchain_core.runnables import Runnable
from langchain_core.tools import BaseTool

FAKE_REPLY = "Hello from the fake model."
FAKE_REASONING = "The user said hello, so a greeting fits."
BLOCKS_TRIGGER = "reply in blocks"
TOOL_TRIGGER = "use the calculator"
PLAN_TRIGGER = "make a plan"
DELEGATE_TRIGGER = "delegate this"
EMAIL_TRIGGER = "send the email"
SLOW_TRIGGER = "take your time"
ERROR_TRIGGER = "fail please"
SLOW_WORDS = 100
SLOW_DELAY = 0.1

SUBTASK = "Look into the subtask."
SUBAGENT_REPLY = "Finding from the subagent."

TOOL_CALLS: dict[str, tuple[str, dict[str, Any]]] = {
    TOOL_TRIGGER: ("multiply", {"a": 6, "b": 7}),
    PLAN_TRIGGER: (
        "write_todos",
        {
            "todos": [
                {"content": "Read the request", "status": "completed"},
                {"content": "Draft the answer", "status": "in_progress"},
                {"content": "Check the answer", "status": "pending"},
            ]
        },
    ),
    DELEGATE_TRIGGER: (
        "task",
        {"description": SUBTASK, "subagent_type": "general-purpose"},
    ),
    EMAIL_TRIGGER: (
        "send_email",
        {"to": "ana@example.com", "subject": "Hello", "body": "See you at noon."},
    ),
}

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


def _reply_slowly() -> Iterator[_Content]:
    for number in range(1, SLOW_WORDS + 1):
        time.sleep(SLOW_DELAY)
        yield f"{number} "


def _call_tool(name: str, args: dict[str, Any]) -> Iterator[AIMessageChunk]:
    first = tool_call_chunk(
        name=name, args="", id=f"call_{uuid.uuid4().hex[:8]}", index=0
    )
    yield AIMessageChunk(content="", tool_call_chunks=[first])
    # Arguments arrive in pieces, as the real providers send them.
    for piece in _words(json.dumps(args)):
        chunk = tool_call_chunk(name=None, args=piece, id=None, index=0)
        yield AIMessageChunk(content="", tool_call_chunks=[chunk])


def _answer(messages: Sequence[BaseMessage]) -> Iterator[AIMessageChunk]:
    asked = _last_human_text(messages)
    if ERROR_TRIGGER in asked:
        raise RuntimeError("The fake model was asked to fail.")
    for trigger, (name, args) in TOOL_CALLS.items():
        if trigger in asked and not isinstance(messages[-1], ToolMessage):
            yield from _call_tool(name, args)
            return
    parts: Iterator[_Content] = iter(
        _words(SUBAGENT_REPLY if asked == SUBTASK else FAKE_REPLY)
    )
    if BLOCKS_TRIGGER in asked:
        parts = _reply_in_blocks()
    elif SLOW_TRIGGER in asked:
        parts = _reply_slowly()
    for content in parts:
        yield AIMessageChunk(content=content)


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
        for message in _answer(messages):
            chunk = ChatGenerationChunk(message=message)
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
