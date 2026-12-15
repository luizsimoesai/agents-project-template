"""Deep agent with planning, tool-use, and runtime model selection."""

from typing import Any

from deepagents import create_deep_agent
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

graph = create_deep_agent(
    model=DEFAULT_MODEL,
    tools=TOOLS,
    system_prompt=_SYSTEM_PROMPT,
    context_schema=Context,
    middleware=_MIDDLEWARE,
    name="deep_agent",
)
