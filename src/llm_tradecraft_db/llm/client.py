"""One model call through the LiteLLM proxy (design 6.7).

The proxy speaks the OpenAI API. Every chat call asks for an answer that
follows a JSON schema, and the answer is still only a proposal: callers
validate what they get. An embedding call returns one vector per text.
Nothing a model or the proxy sends back is logged or put in an error; a
failure is one of the fixed codes.
"""

import json
import math
import urllib.error
import urllib.request
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from llm_tradecraft_db.config import Settings, get_settings
from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater

MAX_RESPONSE_BYTES = 16 * 1024 * 1024
# Where the proxy says which provider model an alias resolved to.
MODEL_HEADER = "x-litellm-model-name"


@dataclass(frozen=True)
class Completion:
    # The answer, parsed. Its shape is whatever the model wrote.
    data: Any
    model_alias: str
    # The provider model the alias resolved to when the call was made.
    model_id: str
    input_tokens: int | None
    output_tokens: int | None
    # What the proxy says of the two counts above, if it says it: the input
    # read from the provider's prompt cache, the input written to it, and
    # the output spent on reasoning.
    cached_input_tokens: int | None = None
    cache_write_tokens: int | None = None
    reasoning_tokens: int | None = None


@dataclass(frozen=True)
class Embeddings:
    # One vector per text, in the order the texts were given.
    vectors: list[list[float]]
    model_alias: str
    # The provider model the alias resolved to when the call was made.
    model_id: str
    input_tokens: int | None
    # Whether the proxy named the model in its header. If not, `model_id`
    # is what the answer's body says, which may be the alias itself.
    model_from_header: bool = True


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        # The key goes to the configured address and nowhere else.
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def _count(usage: Any, key: str) -> int | None:
    value = usage.get(key) if isinstance(usage, dict) else None
    # Within what an integer column holds.
    usable = isinstance(value, int) and not isinstance(value, bool) and 0 <= value < 2**31
    return value if usable else None


def _detail(usage: Any, *places: tuple[str, ...]) -> int | None:
    """A count the proxy reports in one of several places: the first found."""
    for *groups, key in places:
        found = usage
        for group in groups:
            found = found.get(group) if isinstance(found, dict) else None
        count = _count(found, key)
        if count is not None:
            return count
    return None


def usage_details(completions: Sequence[Completion]) -> dict[str, int]:
    """The cache and reasoning counts of a job's calls, summed, for its run
    metadata. A count that no call reported is left out, not given as 0."""
    details: dict[str, int] = {}
    for name in ("cached_input_tokens", "cache_write_tokens", "reasoning_tokens"):
        reported = [
            count for completion in completions if (count := getattr(completion, name)) is not None
        ]
        if reported:
            details[name] = sum(reported)
    return details


def _retry_after(error: urllib.error.HTTPError) -> float | None:
    try:
        return float(error.headers.get("Retry-After", ""))
    except TypeError, ValueError:
        return None


def _post(
    path: str, body: dict[str, Any], *, timeout: float, settings: Settings
) -> tuple[bytes, str | None]:
    """Send one request to the proxy. Returns the response body, read up to
    one byte past the size limit, and the model the proxy says it used."""
    request = urllib.request.Request(
        settings.litellm_base_url.rstrip("/") + path,
        data=json.dumps(body).encode(),
        headers={
            "Authorization": "Bearer " + settings.litellm_api_key.get_secret_value(),
            "Content-Type": "application/json",
        },
    )
    try:
        with _opener.open(request, timeout=timeout) as response:
            return response.read(MAX_RESPONSE_BYTES + 1), response.headers.get(MODEL_HEADER)
    except urllib.error.HTTPError as error:
        status = error.code
        delay = _retry_after(error)
        error.close()
        if status == 429:
            raise RetryLater(FailureCode.RATE_LIMITED, delay) from None
        if status == 408 or status >= 500:
            raise RetryLater(FailureCode.NETWORK) from None
        raise PermanentFailure(FailureCode.MODEL_REJECTED) from None
    except OSError, ValueError:
        # Unreachable, timed out, or cut off; ValueError is a bad address.
        raise RetryLater(FailureCode.NETWORK) from None


def _model_id(resolved: str | None, answer: Any, alias: str) -> str:
    if not isinstance(resolved, str) or not resolved:
        named = answer.get("model") if isinstance(answer, dict) else None
        resolved = named if isinstance(named, str) else ""
    # The answer's own text, so only what can be stored; else the alias.
    return (text_rules.clean(resolved).strip() or alias)[:200]


def complete(
    *,
    alias: str,
    messages: list[dict[str, Any]],
    schema_name: str,
    schema: dict[str, Any],
    timeout: float,
    settings: Settings | None = None,
) -> Completion:
    """Ask the model behind `alias` and return its parsed answer.

    Raises `RetryLater` for what may pass (the proxy unreachable, a rate
    limit, an answer that is not the JSON asked for) and `PermanentFailure`
    for what will not (the request rejected, a refusal, a cut-off answer).
    """
    settings = settings or get_settings()
    raw, resolved = _post(
        "/v1/chat/completions",
        {
            "model": alias,
            "messages": messages,
            "max_tokens": settings.model_max_output_tokens,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": schema_name, "strict": True, "schema": schema},
            },
        },
        timeout=timeout,
        settings=settings,
    )
    invalid = RetryLater(FailureCode.MODEL_OUTPUT_INVALID)
    if len(raw) > MAX_RESPONSE_BYTES:
        raise invalid
    try:
        answer = json.loads(raw)
        choice = answer["choices"][0]
        finish = choice.get("finish_reason")
        content = choice["message"].get("content")
    except ValueError, LookupError, TypeError, AttributeError:
        raise invalid from None
    if finish == "content_filter" or choice["message"].get("refusal"):
        raise PermanentFailure(FailureCode.MODEL_REFUSED)
    if finish == "length":
        raise PermanentFailure(FailureCode.MODEL_OUTPUT_TRUNCATED)
    if not isinstance(content, str):
        raise invalid
    try:
        data = json.loads(content)
    except ValueError:
        raise invalid from None
    usage = answer.get("usage")
    return Completion(
        data=data,
        model_alias=alias,
        model_id=_model_id(resolved, answer, alias),
        input_tokens=_count(usage, "prompt_tokens"),
        output_tokens=_count(usage, "completion_tokens"),
        # The OpenAI place first, then where LiteLLM passes on Anthropic's own count.
        cached_input_tokens=_detail(
            usage, ("prompt_tokens_details", "cached_tokens"), ("cache_read_input_tokens",)
        ),
        cache_write_tokens=_detail(
            usage,
            ("cache_creation_input_tokens",),
            ("prompt_tokens_details", "cache_creation_tokens"),
        ),
        reasoning_tokens=_detail(usage, ("completion_tokens_details", "reasoning_tokens")),
    )


def embed(
    *,
    alias: str,
    texts: list[str],
    input_type: str,
    dimension: int,
    timeout: float,
    settings: Settings | None = None,
) -> Embeddings:
    """Embed `texts` with the model behind `alias`, one vector each.

    `input_type` is `search_document` for what is stored and `search_query`
    for what is asked; a model that tells the two apart needs it. It is
    left out of the request when the `embedding_input_type` setting is off,
    for a backend that refuses a request with it. The width is always sent, because a model's default may be another (design 7.1a).

    Fails as `complete` does. An answer that is not one vector of that
    width per text, of finite numbers, is asked for again.
    """
    settings = settings or get_settings()
    request: dict[str, Any] = {
        "model": alias,
        "input": texts,
        "dimensions": dimension,
        "encoding_format": "float",
    }
    if settings.embedding_input_type:
        request["input_type"] = input_type
    raw, resolved = _post(
        "/v1/embeddings",
        request,
        timeout=timeout,
        settings=settings,
    )
    invalid = RetryLater(FailureCode.MODEL_OUTPUT_INVALID)
    if len(raw) > MAX_RESPONSE_BYTES:
        raise invalid
    try:
        answer = json.loads(raw)
        items = answer["data"]
        by_index = {item["index"]: item["embedding"] for item in items}
        vectors = [by_index[index] for index in range(len(texts))]
    except ValueError, LookupError, TypeError, AttributeError:
        raise invalid from None
    if len(items) != len(texts):
        raise invalid
    for vector in vectors:
        if (
            not isinstance(vector, list)
            or len(vector) != dimension
            or not all(type(value) in (int, float) and math.isfinite(value) for value in vector)
        ):
            raise invalid
    return Embeddings(
        vectors=[[float(value) for value in vector] for vector in vectors],
        model_alias=alias,
        model_id=_model_id(resolved, answer, alias),
        input_tokens=_count(answer.get("usage"), "prompt_tokens"),
        model_from_header=isinstance(resolved, str) and bool(resolved),
    )
