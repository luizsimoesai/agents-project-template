"""The context size really sent to an Ollama server, read from the request."""

import json
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from typing import Any

import pytest

from src.agent.model import (
    DEFAULT_CONTEXT_WINDOW,
    ModelConfig,
    _load,
    clear_model_cache,
)
from src.services.credential_service import CredentialSource


@pytest.fixture
def ollama() -> Iterator[tuple[str, list[dict[str, Any]]]]:
    requests: list[dict[str, Any]] = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            body = self.rfile.read(int(self.headers["content-length"]))
            requests.append(json.loads(body))
            message = {"role": "assistant", "content": "ok"}
            reply = {"model": "m", "message": message, "done": True}
            self.send_response(200)
            self.send_header("content-type", "application/x-ndjson")
            self.end_headers()
            self.wfile.write(json.dumps(reply).encode() + b"\n")

        def log_message(self, *args: Any) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    clear_model_cache()
    yield f"http://127.0.0.1:{server.server_port}", requests
    clear_model_cache()
    server.shutdown()
    server.server_close()


@pytest.mark.parametrize(
    ("context_window", "num_ctx"), [(None, DEFAULT_CONTEXT_WINDOW), (8192, 8192)]
)
async def test_num_ctx_is_sent_to_ollama(
    ollama: tuple[str, list[dict[str, Any]]],
    context_window: int | None,
    num_ctx: int,
) -> None:
    url, requests = ollama
    model = _load(
        ModelConfig("ollama", "qwen", None, url, CredentialSource.DB, 1, context_window)
    )

    reply = await model.ainvoke("hi")

    assert reply.text == "ok"
    assert [request["options"]["num_ctx"] for request in requests] == [num_ctx]
    assert model.profile is not None
    assert model.profile["max_input_tokens"] == num_ctx
