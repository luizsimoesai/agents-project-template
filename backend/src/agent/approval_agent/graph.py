"""Agent that asks before it acts: the run pauses until a person answers."""

from typing import Any

from langchain.agents import create_agent
from langchain.agents.middleware import AgentMiddleware, HumanInTheLoopMiddleware

from src.agent.approval_agent.tools import TOOLS
from src.agent.model import (
    DEFAULT_MODEL,
    Context,
    configurable_model,
    dynamic_system_prompt,
)

_SYSTEM_PROMPT = """You are a helpful AI assistant."""

# Typed with Any because the wrap_model_call middlewares don't declare Context.
_MIDDLEWARE: list[AgentMiddleware[Any, Any, Any]] = [
    # The chat offers these two decisions. A tool that is not listed runs at once.
    HumanInTheLoopMiddleware(
        interrupt_on={
            "send_email": {
                "allowed_decisions": ["approve", "reject"],
                "description": "The assistant wants to send this email.",
            }
        }
    ),
    configurable_model,
    dynamic_system_prompt,
]

graph = create_agent(
    model=DEFAULT_MODEL,
    tools=TOOLS,
    system_prompt=_SYSTEM_PROMPT,
    context_schema=Context,
    middleware=_MIDDLEWARE,
    name="approval_agent",
)
