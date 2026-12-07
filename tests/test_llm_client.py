"""The model client, against a local server standing in for the proxy."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater
from llm_tradecraft_db.llm import client

SCHEMA = {"type": "object", "properties": {}, "required": [], "additionalProperties": False}


def answer(content: object, finish: str = "stop", **extra: object) -> dict:
    return {
        "model": "alias",
        "choices": [{"finish_reason": finish, "message": {"content": content}}],
        "usage": {"prompt_tokens": 12, "completion_tokens": 5},
        **extra,
    }


@pytest.fixture
def proxy():
    """A server that answers each request with the next prepared reply."""
    replies: list[tuple[int, dict[str, str], bytes]] = []
    requests: list[tuple[str, dict[str, str], dict]] = []

    class Proxy(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            body = self.rfile.read(int(self.headers["Content-Length"]))
            requests.append((self.path, dict(self.headers), json.loads(body)))
            status, headers, payload = replies.pop(0)
            self.send_response(status)
            for name, value in headers.items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Proxy)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def reply(body: object, status: int = 200, **headers: str) -> None:
        payload = body if isinstance(body, bytes) else json.dumps(body).encode()
        replies.append((status, headers, payload))

    reply.requests = requests
    reply.settings = Settings(
        litellm_base_url=f"http://127.0.0.1:{server.server_port}/",
        litellm_api_key="sk-test",
        model_max_output_tokens=777,
    )
    yield reply
    server.shutdown()
    server.server_close()


def ask(proxy) -> client.Completion:
    return client.complete(
        alias="alias",
        messages=[{"role": "user", "content": "question"}],
        schema_name="thing",
        schema=SCHEMA,
        timeout=5,
        settings=proxy.settings,
    )


def test_an_answer_is_parsed_and_attributed(proxy) -> None:
    proxy(answer('{"a": 1}'), **{"x-litellm-model-name": "provider/model-7"})
    completion = ask(proxy)
    assert completion == client.Completion(
        data={"a": 1},
        model_alias="alias",
        model_id="provider/model-7",
        input_tokens=12,
        output_tokens=5,
    )
    path, headers, body = proxy.requests[0]
    assert path == "/v1/chat/completions"
    assert headers["Authorization"] == "Bearer sk-test"
    assert body["model"] == "alias"
    assert body["max_tokens"] == 777
    assert body["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "thing", "strict": True, "schema": SCHEMA},
    }


def test_the_model_named_in_the_answer_is_used_without_the_header(proxy) -> None:
    proxy(answer("{}", usage=None, model="provider/model-8"))
    completion = ask(proxy)
    assert (completion.model_id, completion.input_tokens) == ("provider/model-8", None)


def test_what_the_answer_says_about_itself_is_made_storable(proxy) -> None:
    usage = {"prompt_tokens": 2**31, "completion_tokens": True}
    proxy(answer("{}", usage=usage, model="provider\x00name\ud800"))
    proxy(answer("{}", model="\x00"))
    completion = ask(proxy)
    assert completion.model_id == "providername"
    assert (completion.input_tokens, completion.output_tokens) == (None, None)
    assert ask(proxy).model_id == "alias"


def test_the_cache_and_reasoning_counts_are_read_where_the_proxy_gives_them(proxy) -> None:
    usage = {
        "prompt_tokens": 12,
        "completion_tokens": 5,
        "prompt_tokens_details": {"cached_tokens": 8},
        "completion_tokens_details": {"reasoning_tokens": 3},
        "cache_creation_input_tokens": 2,
    }
    proxy(answer("{}", usage=usage))
    completion = ask(proxy)
    assert (
        completion.cached_input_tokens,
        completion.cache_write_tokens,
        completion.reasoning_tokens,
    ) == (8, 2, 3)

    # The other place each cache count may be in, and counts that are none.
    usage = {
        "cache_read_input_tokens": 0,
        "prompt_tokens_details": {"cached_tokens": None, "cache_creation_tokens": 4},
        "completion_tokens_details": {"reasoning_tokens": -1},
    }
    proxy(answer("{}", usage=usage))
    completion = ask(proxy)
    assert (
        completion.cached_input_tokens,
        completion.cache_write_tokens,
        completion.reasoning_tokens,
    ) == (0, 4, None)

    proxy(answer("{}", usage={"prompt_tokens_details": "many", "completion_tokens_details": []}))
    assert client.usage_details([ask(proxy)]) == {}


def test_the_counts_of_several_calls_are_summed_and_an_unreported_one_left_out() -> None:
    def call(**counts: int | None) -> client.Completion:
        return client.Completion(
            data={},
            model_alias="alias",
            model_id="model",
            input_tokens=1,
            output_tokens=1,
            **counts,
        )

    calls = [call(cached_input_tokens=60, reasoning_tokens=0), call(cached_input_tokens=40), call()]
    assert client.usage_details(calls) == {"cached_input_tokens": 100, "reasoning_tokens": 0}
    assert client.usage_details([]) == {}


@pytest.mark.parametrize(
    ("status", "headers", "kind", "code", "delay"),
    [
        (429, {"Retry-After": "7"}, RetryLater, FailureCode.RATE_LIMITED, 7.0),
        (429, {}, RetryLater, FailureCode.RATE_LIMITED, None),
        (503, {}, RetryLater, FailureCode.NETWORK, None),
        (400, {}, PermanentFailure, FailureCode.MODEL_REJECTED, None),
        (401, {}, PermanentFailure, FailureCode.MODEL_REJECTED, None),
        # Followed, the key would go wherever the answer pointed.
        (307, {"Location": "http://127.0.0.1:9/"}, PermanentFailure, FailureCode.MODEL_REJECTED, 0),
    ],
)
def test_an_error_status_becomes_a_fixed_failure(proxy, status, headers, kind, code, delay) -> None:
    proxy({"error": {"message": "secret detail"}}, status, **headers)
    with pytest.raises(kind) as failure:
        ask(proxy)
    assert failure.value.code == code
    assert "secret" not in str(failure.value)
    if kind is RetryLater:
        assert failure.value.delay == delay
    assert len(proxy.requests) == 1


@pytest.mark.parametrize(
    ("body", "kind", "code"),
    [
        (answer(None, "content_filter"), PermanentFailure, FailureCode.MODEL_REFUSED),
        (answer('{"a": '), RetryLater, FailureCode.MODEL_OUTPUT_INVALID),
        (answer('{"a": ', "length"), PermanentFailure, FailureCode.MODEL_OUTPUT_TRUNCATED),
        (answer(None), RetryLater, FailureCode.MODEL_OUTPUT_INVALID),
        ({"choices": []}, RetryLater, FailureCode.MODEL_OUTPUT_INVALID),
        ([1, 2], RetryLater, FailureCode.MODEL_OUTPUT_INVALID),
        (b"<html>", RetryLater, FailureCode.MODEL_OUTPUT_INVALID),
    ],
)
def test_an_unusable_answer_becomes_a_fixed_failure(proxy, body, kind, code) -> None:
    proxy(body)
    with pytest.raises(kind) as failure:
        ask(proxy)
    assert failure.value.code == code


def test_an_unreachable_proxy_is_retried() -> None:
    settings = Settings(litellm_base_url="http://127.0.0.1:9")
    with pytest.raises(RetryLater) as failure:
        client.complete(
            alias="a", messages=[], schema_name="t", schema=SCHEMA, timeout=2, settings=settings
        )
    assert failure.value.code == FailureCode.NETWORK


def test_the_key_is_not_shown_with_the_settings() -> None:
    assert "sk-test" not in repr(Settings(litellm_api_key="sk-test"))


# Embeddings


def vectors(*rows: list, **extra: object) -> dict:
    return {
        "model": "alias",
        "data": [{"index": index, "embedding": row} for index, row in enumerate(rows)],
        "usage": {"prompt_tokens": 9},
        **extra,
    }


def embed(proxy, texts: list[str] | None = None) -> client.Embeddings:
    return client.embed(
        alias="alias",
        texts=texts or ["one", "two"],
        input_type="search_document",
        dimension=3,
        timeout=5,
        settings=proxy.settings,
    )


def test_texts_are_embedded_in_the_order_given(proxy) -> None:
    body = vectors([1, 0, 0], [0.5, 0.25, 0])
    body["data"].reverse()
    proxy(body, **{"x-litellm-model-name": "provider/embedder"})
    result = embed(proxy)
    assert result == client.Embeddings(
        vectors=[[1.0, 0.0, 0.0], [0.5, 0.25, 0.0]],
        model_alias="alias",
        model_id="provider/embedder",
        input_tokens=9,
    )
    path, headers, sent = proxy.requests[0]
    assert (path, headers["Authorization"]) == ("/v1/embeddings", "Bearer sk-test")
    assert sent == {
        "model": "alias",
        "input": ["one", "two"],
        "input_type": "search_document",
        "dimensions": 3,
        "encoding_format": "float",
    }


def test_the_input_type_is_left_out_when_the_setting_is_off(proxy) -> None:
    proxy(vectors([1, 0, 0], [0, 1, 0]), **{"x-litellm-model-name": "provider/embedder"})
    settings = proxy.settings.model_copy(update={"embedding_input_type": False})
    client.embed(
        alias="alias",
        texts=["one", "two"],
        input_type="search_query",
        dimension=3,
        timeout=5,
        settings=settings,
    )
    assert proxy.requests[0][2] == {
        "model": "alias",
        "input": ["one", "two"],
        "dimensions": 3,
        "encoding_format": "float",
    }


@pytest.mark.parametrize(
    "body",
    [
        vectors([1, 0, 0]),  # one vector for two texts
        vectors([1, 0, 0], [1, 0, 0], [1, 0, 0]),
        vectors([1, 0, 0], [1, 0]),  # another width
        vectors([1, 0, 0], [1, 0, "0"]),
        vectors([1, 0, 0], [1, 0, True]),
        vectors([1, 0, 0], "AAAA"),
        b'{"data": [{"index": 0, "embedding": [1, 0, 0]}, {"index": 1, "embedding": [NaN, 0, 0]}]}',
        {"data": [{"index": 0, "embedding": [1, 0, 0]}, {"index": 0, "embedding": [1, 0, 0]}]},
        {"data": "none"},
        {"data": [[1, 0, 0], [1, 0, 0]]},
        [],
        b"not json",
    ],
)
def test_an_unusable_embedding_answer_is_asked_for_again(proxy, body) -> None:
    proxy(body)
    with pytest.raises(RetryLater) as raised:
        embed(proxy)
    assert raised.value.code == FailureCode.MODEL_OUTPUT_INVALID


def test_an_embedding_request_fails_as_a_chat_request_does(proxy) -> None:
    proxy({}, status=429, **{"Retry-After": "7"})
    with pytest.raises(RetryLater) as raised:
        embed(proxy)
    assert (raised.value.code, raised.value.delay) == (FailureCode.RATE_LIMITED, 7.0)
    proxy({}, status=400)
    with pytest.raises(PermanentFailure) as refused:
        embed(proxy)
    assert refused.value.code == FailureCode.MODEL_REJECTED
