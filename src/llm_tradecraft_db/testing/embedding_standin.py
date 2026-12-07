"""A stand-in for the embedding model of the test stack.

Run with:
    python -m llm_tradecraft_db.testing.embedding_standin --port 4010

It answers the one request `llm/client.py` makes for an embedding,
`POST /v1/embeddings`, with the fixed vectors of `testing/vectors.py`, and
says it is a model the search index accepts. No model service is called.

For the test of a search while the model cannot be reached:
    POST /_control {"fail": true}    embedding requests answer 503
    POST /_control {"fail": false}   and are answered again
    GET  /_control                   {"fail": ..., "requests": ...}

It answers nothing else.
"""

import argparse
import json
import signal
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from llm_tradecraft_db.db.models.search import EMBEDDING_DIMENSION
from llm_tradecraft_db.llm.client import MODEL_HEADER
from llm_tradecraft_db.testing import vectors

MAX_BODY_BYTES = 4 * 1024 * 1024
MAX_TEXTS = 256


class State:
    """Whether embedding requests fail, and how many were answered."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.fail = False
        self.requests = 0

    def set_fail(self, fail: bool) -> None:
        with self._lock:
            self.fail = fail

    def count(self) -> None:
        with self._lock:
            self.requests += 1

    def as_dict(self) -> dict[str, Any]:
        with self._lock:
            return {"fail": self.fail, "requests": self.requests}


class Handler(BaseHTTPRequestHandler):
    server_version = "embedding-standin"
    protocol_version = "HTTP/1.1"

    @property
    def state(self) -> State:
        return self.server.state  # type: ignore[attr-defined]

    def log_message(self, format: str, *args: Any) -> None:
        # Quiet: a request line could hold nothing secret, but the bearer
        # header and the texts are never written anywhere either.
        return

    def _send(self, status: int, body: dict[str, Any], headers: dict[str, str] | None = None):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def _body(self) -> Any:
        """The request's JSON, or None when there is none that can be used."""
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            self.close_connection = True
            return None
        if not 0 <= length <= MAX_BODY_BYTES:
            self.close_connection = True
            return None
        try:
            return json.loads(self.rfile.read(length))
        except ValueError:
            return None

    def do_GET(self) -> None:
        if self.path == "/_control":
            self._send(200, self.state.as_dict())
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self) -> None:
        body = self._body()
        if self.path == "/_control":
            fail = body.get("fail") if isinstance(body, dict) else None
            if not isinstance(fail, bool):
                self._send(422, {"error": 'expected {"fail": true} or {"fail": false}'})
                return
            self.state.set_fail(fail)
            self._send(200, self.state.as_dict())
        elif self.path == "/v1/embeddings":
            self._embed(body)
        else:
            self._send(404, {"error": "not found"})

    def _embed(self, body: Any) -> None:
        if self.state.as_dict()["fail"]:
            self._send(503, {"error": "the stand-in was told to fail"})
            return
        texts = body.get("input") if isinstance(body, dict) else None
        if isinstance(texts, str):
            texts = [texts]
        if (
            not isinstance(texts, list)
            or not 1 <= len(texts) <= MAX_TEXTS
            or not all(isinstance(text, str) for text in texts)
            or body.get("dimensions", EMBEDDING_DIMENSION) != EMBEDDING_DIMENSION
        ):
            self._send(400, {"error": "not an embedding request this stand-in answers"})
            return
        self.state.count()
        words = sum(len(text.split()) for text in texts)
        self._send(
            200,
            {
                "object": "list",
                "model": vectors.MODEL_ID,
                "data": [
                    {"object": "embedding", "index": index, "embedding": vectors.vector(text)}
                    for index, text in enumerate(texts)
                ],
                "usage": {"prompt_tokens": words, "total_tokens": words},
            },
            # Where the LiteLLM proxy names the model an alias resolved to.
            {MODEL_HEADER: vectors.MODEL_ID},
        )


def make_server(host: str, port: int) -> ThreadingHTTPServer:
    """A server ready to `serve_forever`. Port 0 picks a free one."""
    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    server.state = State()  # type: ignore[attr-defined]
    return server


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, required=True)
    arguments = parser.parse_args(argv)
    server = make_server(arguments.host, arguments.port)

    def stop(signum: int, frame: Any) -> None:
        raise KeyboardInterrupt

    # As the first process of a container it would otherwise ignore the signal.
    signal.signal(signal.SIGTERM, stop)
    print(f"embedding stand-in on {arguments.host}:{server.server_address[1]}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
