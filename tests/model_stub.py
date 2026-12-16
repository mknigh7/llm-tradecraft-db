"""A stand-in for the model, for the tests of the jobs that call one."""

import pytest

from llm_tradecraft_db.llm import client


@pytest.fixture
def model(monkeypatch: pytest.MonkeyPatch):
    """Replace the model with one that gives the prepared answers in turn."""
    answers: list[object] = []
    calls: list[dict] = []

    def complete(**call) -> client.Completion:
        # The attribution stage is in every chain. Its request is answered
        # from a list of its own, and with no links when that is empty, so
        # that a test of another stage prepares nothing for it.
        if call.get("schema_name") == "attribution":
            complete.attribution_calls.append(call)
            answer = complete.attribution.pop(0) if complete.attribution else {"behaviors": []}
        elif call.get("schema_name") == "targeting":
            # So is the targeting stage, which finds nothing unless asked to.
            complete.targeting_calls.append(call)
            answer = complete.targeting.pop(0) if complete.targeting else {"targets": []}
        else:
            calls.append(call)
            answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return client.Completion(
            data=answer,
            model_alias=call["alias"],
            model_id="provider/model-1",
            input_tokens=100,
            output_tokens=20,
            **complete.usage,
        )

    embedded: list[dict] = []

    def embed(**call) -> client.Embeddings:
        embedded.append(call)
        if complete.embed_error:
            raise complete.embed_error.pop(0)
        return client.Embeddings(
            # Told apart by their first two numbers: the length of the
            # text and its last character.
            vectors=[
                [float(len(text)), float(ord(text[-1]))] + [0.5] * (call["dimension"] - 2)
                for text in call["texts"]
            ],
            model_alias=call["alias"],
            model_id=complete.embedding_models[
                min(len(embedded), len(complete.embedding_models)) - 1
            ],
            input_tokens=7,
        )

    monkeypatch.setattr(client, "complete", complete)
    monkeypatch.setattr(client, "embed", embed)
    complete.answers = answers
    complete.calls = calls
    complete.attribution = []
    complete.attribution_calls = []
    complete.targeting = []
    complete.targeting_calls = []
    complete.embedded = embedded
    complete.embed_error = []
    # The cache and reasoning counts of each answer; none unless a test sets them.
    complete.usage = {}
    # The model that answers each embedding request; the last one repeats.
    complete.embedding_models = ["openrouter/cohere/embed-5-fast"]
    return complete
