"""``approval_agent`` runs ``send_email`` only after a person approves it."""

import uuid
from typing import Any
from unittest.mock import patch

import pytest
from langchain_core.messages import HumanMessage, ToolMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from src.agent.approval_agent.graph import graph
from src.agent.fake_model import EMAIL_TRIGGER, FAKE_REPLY, build
from src.agent.model import Context, ModelConfig


@pytest.fixture
def agent(monkeypatch: pytest.MonkeyPatch) -> Any:
    async def resolve(_ctx: Context) -> ModelConfig:
        return ModelConfig("fake", "echo", None, None, None, None)

    # The server adds the checkpointer; without one a run cannot pause.
    monkeypatch.setattr(graph, "checkpointer", InMemorySaver())
    with (
        patch("src.agent.model.resolve_model_config", resolve),
        patch("src.agent.model._load", lambda _cfg: build()),
    ):
        yield graph


@pytest.mark.parametrize(
    ("decision", "status", "result"),
    [
        ("approve", "success", "Email to ana@example.com sent (simulated)."),
        ("reject", "error", "The tool was not executed"),
    ],
)
async def test_waits_for_the_decision(
    agent: Any, decision: str, status: str, result: str
) -> None:
    config = {"configurable": {"thread_id": str(uuid.uuid4())}}
    context = Context(model="fake:echo")

    asked = await agent.ainvoke(
        {"messages": [HumanMessage(EMAIL_TRIGGER)]}, config, context=context
    )
    [pending] = asked["__interrupt__"]
    [request] = pending.value["action_requests"]
    assert (request["name"], request["args"]["to"]) == ("send_email", "ana@example.com")
    assert not any(isinstance(m, ToolMessage) for m in asked["messages"])

    answer = Command(resume={"decisions": [{"type": decision}]})
    done = await agent.ainvoke(answer, config, context=context)
    [tool_message] = [m for m in done["messages"] if isinstance(m, ToolMessage)]
    assert tool_message.status == status
    assert result in tool_message.text
    assert done["messages"][-1].text == FAKE_REPLY
