"""The tools each graph really exposes, read from the compiled graph.

A library upgrade can add or drop built-in tools without touching our code
(DeepAgents 0.7 dropped ``write_todos`` and added ``delete``), so any change
here must be a decision.
"""

from typing import Any

from src.agent.approval_agent.graph import graph as approval_agent
from src.agent.basic_agent.graph import graph as basic_agent
from src.agent.deep_agent.graph import graph as deep_agent
from src.agent.model import DEFAULT_MODEL
from src.services.catalog import catalogue_path, load_seed_catalogue


def _tools(graph: Any) -> set[str]:
    return set(graph.nodes["tools"].bound.tools_by_name)


def test_basic_agent_has_only_its_own_tools() -> None:
    assert _tools(basic_agent) == {"add", "multiply"}


def test_approval_agent_has_only_its_own_tool() -> None:
    assert _tools(approval_agent) == {"send_email"}


def test_deep_agent_keeps_planning_and_delegation() -> None:
    assert _tools(deep_agent) == {
        "get_weather",
        "write_todos",
        "task",
        # Files are virtual: they live in the conversation's state.
        "ls",
        "read_file",
        "write_file",
        "edit_file",
        "delete",
        "glob",
        "grep",
        # Returns an error: the default backend has no sandbox.
        "execute",
    }


def test_graphs_and_catalogue_share_one_default_model() -> None:
    entries = load_seed_catalogue(catalogue_path("DEVELOPMENT"))
    assert [e["model_id"] for e in entries if e.get("is_default")] == [DEFAULT_MODEL]
