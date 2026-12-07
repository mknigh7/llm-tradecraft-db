"""Changing the embedding model while the application runs (design 7.1a):
registering a model, embedding again, dropping the old one.
"""

import dataclasses

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, sessionmaker
from test_enrich import CHAIN, EVIDENCE, add_report, document, publish, release, run  # noqa: F401  (release: a fixture)

from llm_tradecraft_db import cli
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import AuditLog, Embedding, EmbeddingModel, Job
from llm_tradecraft_db.enrich import backfill_job, embedding_models
from llm_tradecraft_db.jobs.failures import FailureCode, RetryLater
from llm_tradecraft_db.jobs.registry import HANDLERS
from llm_tradecraft_db.llm import client

OLD = "openrouter/cohere/embed-5-fast"
NEW = "bedrock/amazon.titan-embed-text-v2:0"


def indexes(session: Session) -> dict[str, str]:
    return dict(
        tuple(row)
        for row in session.execute(
            text(
                "SELECT indexname, indexdef FROM pg_indexes"
                " WHERE tablename = 'embedding' AND indexname LIKE 'ix_embedding_hnsw_%'"
            )
        )
    )


def test_the_model_the_alias_names_is_registered(run_cli, session: Session, model) -> None:
    model.embedding_models[:] = [NEW]
    code, out, _ = run_cli("embeddings", "register")
    assert code == 0
    row = session.scalars(select(EmbeddingModel).where(EmbeddingModel.model_id == NEW)).one()
    assert row.index_name == f"ix_embedding_hnsw_model_{row.id}"
    assert f"Registered {NEW}; its vector index is {row.index_name}." in out
    definition = indexes(session)[row.index_name]
    assert "USING hnsw (embedding vector_cosine_ops)" in definition
    assert f"WHERE (model_id = '{NEW}'::text)" in definition
    assert model.embedded == [
        {
            "alias": get_settings().model_embedding,
            "texts": ["probe"],
            "input_type": "search_document",
            "dimension": 1024,
            "timeout": embedding_models.PROBE_SECONDS,
            "settings": get_settings(),
        }
    ]
    assert session.scalars(
        select(AuditLog.detail).where(AuditLog.action == "embedding.model.register")
    ).all() == [{"model_id": NEW}]

    # Again: nothing is made, and nothing fails.
    code, out, _ = run_cli("embeddings", "register")
    assert (code, out) == (
        0,
        f"{NEW} is registered already; its vector index is {row.index_name}.\n",
    )
    assert len(indexes(session)) == 4


def test_a_model_id_with_a_quote_in_it_is_only_a_model_id(run_cli, session: Session, model) -> None:
    odd = "provider/it's; DROP TABLE embedding --"
    model.embedding_models[:] = [odd]
    assert run_cli("embeddings", "register")[0] == 0
    name = session.scalar(select(EmbeddingModel.index_name).where(EmbeddingModel.model_id == odd))
    assert "'provider/it''s; DROP TABLE embedding --'" in indexes(session)[name]
    model.embedding_models[:] = [OLD]
    assert run_cli("embeddings", "drop", odd)[0] == 0
    assert name not in indexes(session)


def test_an_alias_that_names_no_model_is_not_registered(
    run_cli, session: Session, model, monkeypatch
) -> None:
    alias = get_settings().model_embedding
    model.embedding_models[:] = [alias]
    answer = client.embed

    def unnamed(**call) -> client.Embeddings:
        return dataclasses.replace(answer(**call), model_from_header=False)

    monkeypatch.setattr(client, "embed", unnamed)
    code, _, err = run_cli("embeddings", "register")
    assert code == 1
    assert "did not say which model answered" in err
    assert session.scalar(select(func.count()).select_from(EmbeddingModel)) == 3

    # A route named as its model is: the proxy's header says so itself.
    monkeypatch.setattr(client, "embed", answer)
    assert run_cli("embeddings", "register")[0] == 0
    assert alias in embedding_models.registered(session)


def test_a_proxy_that_does_not_answer_registers_nothing(run_cli, session: Session, model) -> None:
    model.embed_error.append(RetryLater(FailureCode.NETWORK))
    code, _, err = run_cli("embeddings", "register")
    assert code == 1
    assert err.startswith("error: the embedding alias did not answer: ")
    assert session.scalar(select(func.count()).select_from(EmbeddingModel)) == 3


@pytest.fixture
def unregister(committed: sessionmaker[Session]):
    """Drops what a test registered for good, when the test has ended."""
    yield
    with committed() as session:
        for model_id in session.scalars(
            select(EmbeddingModel.model_id).where(
                EmbeddingModel.index_name.like("ix_embedding_hnsw_model_%")
            )
        ).all():
            embedding_models.drop(session, model_id)
        session.commit()


def vectors_by_model(session: Session) -> dict[str, int]:
    return {row.model_id: row.vectors for row in embedding_models.listing(session) if row.vectors}


@pytest.mark.usefixtures("release", "unregister")
def test_the_model_is_changed_with_commands_alone(
    committed: sessionmaker[Session], model, capsys
) -> None:
    def admin(*argv: str) -> tuple[int, str, str]:
        code = cli.main(argv, session_factory=committed)
        captured = capsys.readouterr()
        return code, captured.out, captured.err

    publish(committed, model, EVIDENCE, {"mappings": []})
    with committed() as session:
        assert vectors_by_model(session) == {OLD: 3}

    # The alias is pointed at another model. Until it is registered,
    # nothing of it is stored.
    model.embedding_models[:] = [NEW]
    assert admin("embeddings", "backfill")[0] == 0
    assert run(committed) == JobKind.EMBEDDING_BACKFILL
    with committed() as session:
        failed = session.scalars(select(Job).order_by(Job.id.desc())).first()
        assert failed.error.split(":")[0] == "embedding_model_not_indexed"
        assert vectors_by_model(session) == {OLD: 3}

    assert admin("embeddings", "register")[0] == 0
    code, out, _ = admin("embeddings", "backfill")
    assert code == 0 and out.startswith("Queued job ")
    assert admin("embeddings", "backfill")[1] == "A backfill is queued or running already.\n"
    assert [run(committed), run(committed)] == [JobKind.EMBEDDING_BACKFILL, None]
    with committed() as session:
        assert vectors_by_model(session) == {OLD: 3, NEW: 3}

    # A backfill passes over a busy report. While one lacks the new
    # model's vectors, the old model, which has its only ones, stays.
    with committed() as session:
        gone = session.execute(
            text("DELETE FROM embedding WHERE model_id = :model AND behavior_id IS NOT NULL"),
            {"model": NEW},
        ).rowcount
        session.commit()
    assert gone == 2
    code, out, _ = admin("embeddings", "list")
    assert f"{NEW}  1 vector  1 published report not fully embedded" in out
    assert f"{OLD}  3 vectors  0 published reports not fully embedded" in out
    code, _, err = admin("embeddings", "drop", OLD)
    assert code == 1 and err.startswith(f"error: 1 published report still lack vectors of {NEW}")
    assert admin("embeddings", "backfill")[0] == 0
    assert [run(committed), run(committed)] == [JobKind.EMBEDDING_BACKFILL, None]

    # The row's name for the index is not what is dropped: the
    # application's role can write the row.
    with committed() as session:
        session.execute(
            text(
                "UPDATE embedding_model SET index_name = 'ix_report_section_search_vector'"
                " WHERE model_id = :model"
            ),
            {"model": OLD},
        )
        session.commit()

    # The model in use is not dropped; the old one is, with its index.
    code, _, err = admin("embeddings", "drop", NEW)
    assert (code, err) == (
        1,
        f"error: {NEW} is the model the embedding alias names now; it is not dropped\n",
    )
    code, out, _ = admin("embeddings", "drop", OLD)
    assert (code, out) == (0, f"Dropped {OLD}: 3 vectors deleted.\n")
    with committed() as session:
        assert vectors_by_model(session) == {NEW: 3}
        assert "ix_embedding_hnsw_openrouter_cohere_5_fast" not in indexes(session)
        assert session.scalar(text("SELECT to_regclass('ix_report_section_search_vector')"))
        assert OLD not in embedding_models.registered(session)
    code, _, err = admin("embeddings", "drop", OLD)
    assert (code, err) == (1, f"error: no model {OLD} is registered or has vectors\n")

    code, out, _ = admin("embeddings", "list")
    assert code == 0
    assert (
        f"{NEW}  3 vectors  0 published reports not fully embedded  ix_embedding_hnsw_model_" in out
    )
    assert OLD not in out

    # A report analyzed from here on is stored under the new model.
    publish(committed, model, EVIDENCE, {"mappings": []})
    with committed() as session:
        assert vectors_by_model(session) == {NEW: 6}

    # The old model is put back for the tests that follow: it is one of
    # the three every database starts with.
    model.embedding_models[:] = [OLD]
    assert admin("embeddings", "register")[0] == 0
    with committed() as session:
        session.execute(
            text(
                "ALTER INDEX ix_embedding_hnsw_model_"
                + str(
                    session.scalar(select(EmbeddingModel.id).where(EmbeddingModel.model_id == OLD))
                )
                + " RENAME TO ix_embedding_hnsw_openrouter_cohere_5_fast"
            )
        )
        session.execute(
            text(
                "UPDATE embedding_model SET index_name ="
                " 'ix_embedding_hnsw_openrouter_cohere_5_fast' WHERE model_id = :model"
            ),
            {"model": OLD},
        )
        session.commit()


@pytest.mark.usefixtures("release", "unregister")
def test_a_model_dropped_while_a_job_ran_is_not_stored(
    committed: sessionmaker[Session], model, monkeypatch
) -> None:
    """The job read that the model was registered; it is dropped before
    the job stores."""
    publish(committed, model, EVIDENCE, {"mappings": []})
    model.embedding_models[:] = [NEW]
    with committed() as session:
        embedding_models.register(session, NEW)
        session.commit()
    work = backfill_job.HANDLER.work

    def work_then_drop(context):
        result = work(context)
        with committed() as session:
            embedding_models.drop(session, NEW)
            session.commit()
        return result

    monkeypatch.setitem(
        HANDLERS,
        JobKind.EMBEDDING_BACKFILL,
        dataclasses.replace(backfill_job.HANDLER, work=work_then_drop),
    )
    with committed() as session:
        backfill_job.queue_backfill(session, created_by=None, wait_seconds=5.0)
        session.commit()
    assert run(committed) == JobKind.EMBEDDING_BACKFILL
    with committed() as session:
        failed = session.scalars(select(Job).order_by(Job.id.desc())).first()
        assert (failed.state, failed.error.split(":")[0]) == (
            "failed",
            "embedding_model_not_indexed",
        )
        assert (
            session.scalar(
                select(func.count()).select_from(Embedding).where(Embedding.model_id == NEW)
            )
            == 0
        )


@pytest.mark.usefixtures("release")
def test_a_report_with_nothing_to_embed_is_indexed(committed: sessionmaker[Session], model) -> None:
    """Headings alone and no behavior: no model is asked, so none is named,
    and none has to be registered."""
    add_report(committed, JobKind.EXTRACTION, markdown="# One\n\n# Two")
    model.answers += [document(), {"mappings": []}]
    assert [run(committed) for _ in CHAIN[:5]] == CHAIN[:5]
    assert model.embedded == []
    with committed() as session:
        indexing = session.scalars(select(Job).where(Job.kind == JobKind.INDEXING)).one()
        assert (indexing.state, indexing.error) == ("succeeded", None)
