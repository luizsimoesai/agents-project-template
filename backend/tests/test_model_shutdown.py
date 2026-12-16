"""A model past its announced shutdown fails with a readable error.

Uses the real OpenAI and Anthropic clients against a local server that answers
the way the providers do for a model that no longer exists.
"""

import json
from collections.abc import Iterator
from datetime import date
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from typing import Any

import pytest
from langchain_core.messages import HumanMessage

from src.agent import model as model_module
from src.agent.approval_agent.graph import graph as approval_agent
from src.agent.basic_agent.graph import graph as basic_agent
from src.agent.deep_agent.graph import graph as deep_agent
from src.agent.model import (
    Context,
    ModelConfig,
    ModelShutDownError,
    clear_model_cache,
)
from src.services.credential_service import CredentialSource
from src.services.model_retirement import find_retirement

_BEFORE = date(2027, 1, 13)
_AFTER = date(2027, 1, 14)
_ERROR = {"type": "error", "error": {"type": "not_found_error", "message": "gone"}}


class _Provider(HTTPServer):
    status = 404


@pytest.fixture
def provider(monkeypatch: pytest.MonkeyPatch) -> Iterator[_Provider]:
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            self.rfile.read(int(self.headers["content-length"]))
            self.send_response(server.status)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(_ERROR).encode())

        def log_message(self, *args: Any) -> None:
            pass

    server = _Provider(("127.0.0.1", 0), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    # Read by the clients themselves: our own base_url stays empty.
    monkeypatch.setenv("OPENAI_BASE_URL", url)
    monkeypatch.setenv("OPENAI_API_BASE", url)
    monkeypatch.setenv("ANTHROPIC_BASE_URL", url)
    monkeypatch.setenv("ANTHROPIC_API_URL", url)
    clear_model_cache()
    yield server
    clear_model_cache()
    server.shutdown()
    server.server_close()


async def _run(
    monkeypatch: pytest.MonkeyPatch,
    today: date,
    model: str = "openai:gpt-4o",
    *,
    graph: Any = basic_agent,
    base_url: str | None = None,
) -> None:
    provider, name = model.split(":")
    cfg = ModelConfig(provider, name, "sk-test", base_url, CredentialSource.DB, 1)

    async def resolve(_ctx: Context) -> ModelConfig:
        return cfg

    monkeypatch.setattr(model_module, "resolve_model_config", resolve)
    monkeypatch.setattr(
        model_module, "find_retirement", lambda m: find_retirement(m, today=today)
    )
    await graph.ainvoke(
        {"messages": [HumanMessage("hi")]}, context=Context(model=model)
    )


@pytest.mark.parametrize(
    "graph",
    [basic_agent, deep_agent, approval_agent],
    ids=["basic", "deep", "approval"],
)
@pytest.mark.parametrize(
    ("model", "replacement"),
    [
        ("openai:gpt-4o", "gpt-6-luna"),
        ("anthropic:claude-sonnet-4-5", "claude-sonnet-5-5"),
    ],
)
async def test_names_the_model_and_its_replacement(
    provider: _Provider,
    monkeypatch: pytest.MonkeyPatch,
    graph: Any,
    model: str,
    replacement: str,
) -> None:
    with pytest.raises(ModelShutDownError) as raised:
        await _run(monkeypatch, _AFTER, model, graph=graph)
    assert model in str(raised.value)
    assert replacement in str(raised.value)
    assert raised.value.__cause__ is not None


async def test_keeps_the_provider_error_before_the_date(
    provider: _Provider, monkeypatch: pytest.MonkeyPatch
) -> None:
    with pytest.raises(Exception, match="gone") as raised:
        await _run(monkeypatch, _BEFORE)
    assert not isinstance(raised.value, ModelShutDownError)


async def test_keeps_errors_with_another_cause(
    provider: _Provider, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider.status = 401  # a wrong key says nothing about the model
    with pytest.raises(Exception, match="gone") as raised:
        await _run(monkeypatch, _AFTER)
    assert not isinstance(raised.value, ModelShutDownError)


async def test_another_server_has_its_own_schedule(
    provider: _Provider, monkeypatch: pytest.MonkeyPatch
) -> None:
    url = f"http://127.0.0.1:{provider.server_port}"
    with pytest.raises(Exception, match="gone") as raised:
        await _run(monkeypatch, _AFTER, base_url=url)
    assert not isinstance(raised.value, ModelShutDownError)
