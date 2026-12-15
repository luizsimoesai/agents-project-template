"""Deep agent with planning, tool-use, and runtime model selection."""

from typing import Any

from deepagents import SubAgent, create_deep_agent
from deepagents.middleware.subagents import GENERAL_PURPOSE_SUBAGENT
from langchain.agents.middleware import AgentMiddleware, TodoListMiddleware

from src.agent.deep_agent.tools import TOOLS
from src.agent.model import (
    DEFAULT_MODEL,
    Context,
    configurable_model,
    dynamic_system_prompt,
)

_SYSTEM_PROMPT = """You are a helpful AI assistant."""

# Typed with Any because the wrap_model_call middlewares don't declare Context.
_MIDDLEWARE: list[AgentMiddleware[Any, Any, Any]] = [
    # DeepAgents 0.7 dropped planning from its defaults; this keeps `write_todos`.
    TodoListMiddleware(),
    configurable_model,
    dynamic_system_prompt,
]

# DeepAgents' default subagent does not inherit our middleware, so it would call
# the static model below. It keeps its own prompt: the assistant's
# (dynamic_system_prompt) is written for the conversation, not for a subtask.
_GENERAL_PURPOSE: SubAgent = {
    **GENERAL_PURPOSE_SUBAGENT,
    "middleware": [configurable_model],
}

graph = create_deep_agent(
    model=DEFAULT_MODEL,
    tools=TOOLS,
    system_prompt=_SYSTEM_PROMPT,
    context_schema=Context,
    middleware=_MIDDLEWARE,
    subagents=[_GENERAL_PURPOSE],
    name="deep_agent",
)
