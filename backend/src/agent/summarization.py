"""Summaries of long deep_agent conversations, for the model picked at runtime."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any

from deepagents.backends.protocol import BackendProtocol
from deepagents.middleware.summarization import (
    SummarizationMiddleware,
    SummarizationState,
    create_summarization_middleware,
)
from langchain.agents.middleware import AgentMiddleware, ModelRequest, ModelResponse
from langchain.agents.middleware.summarization import ContextSize
from langchain.agents.middleware.types import ExtendedModelResponse
from langchain_core.language_models import BaseChatModel

from src.agent.model import (
    DEFAULT_CONTEXT_WINDOW,
    explain_shutdown,
    load_selected_model,
)

# DeepAgents' own fractions for models whose window is known.
_TRIGGER = 0.85
_KEEP = 0.10


def _summarizer(model: BaseChatModel, backend: BackendProtocol) -> Any:
    if isinstance((model.profile or {}).get("max_input_tokens"), int):
        return create_summarization_middleware(model, backend)
    # No window in the catalogue and none known to LangChain. Too low a guess only
    # means an earlier summary; too high means a refused request.
    trigger: ContextSize = ("tokens", int(DEFAULT_CONTEXT_WINDOW * _TRIGGER))
    keep: ContextSize = ("tokens", int(DEFAULT_CONTEXT_WINDOW * _KEEP))
    return SummarizationMiddleware(
        model=model,
        backend=backend,
        trigger=trigger,
        keep=keep,
        trim_tokens_to_summarize=None,
        truncate_args_settings={"trigger": trigger, "keep": keep},
    )


class SelectedModelSummarization(AgentMiddleware[Any, Any, Any]):
    """Replaces DeepAgents' summarization, which is tied to the static model.

    On each call it resolves the conversation's model and hands over to the
    DeepAgents middleware configured for it, so that model writes the summary
    and its window decides when. The replacement is by name, so every agent
    and subagent has to list it.
    """

    state_schema = SummarizationState
    trace_policy = SummarizationMiddleware.trace_policy

    def __init__(self, backend: BackendProtocol) -> None:
        super().__init__()
        self._backend = backend

    @property
    def name(self) -> str:
        return "SummarizationMiddleware"

    async def awrap_model_call(
        self,
        request: ModelRequest[Any],
        handler: Callable[[ModelRequest[Any]], Awaitable[ModelResponse[Any]]],
    ) -> ModelResponse[Any] | ExtendedModelResponse[Any]:
        ctx: Any = request.runtime.context
        cfg, model = await load_selected_model(ctx)
        summarizer = _summarizer(model, self._backend)
        result: ModelResponse[Any] | ExtendedModelResponse[Any]
        with explain_shutdown(ctx.model, cfg):
            result = await summarizer.awrap_model_call(
                request.override(model=model), handler
            )
        return result
