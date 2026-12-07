"""Which embedding models are in use, changed while the application runs
(design 7.1a).

A model is in use once it is registered: it has a row in `embedding_model`
and a partial HNSW index over its vectors. The indexing and backfill jobs
store vectors of a registered model only. Changing the model is then: point
the alias at the new one, register it, run the backfill, drop the old one.
Nothing here needs a release of the application.

Registering and dropping make and drop an index, which the owner of the
`embedding` table alone may do. The admin commands run as the owner; the
application's role (`db/roles.py`) cannot.
"""

from dataclasses import dataclass

from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from llm_tradecraft_db.config import Settings, get_settings
from llm_tradecraft_db.db.enums import ReportState
from llm_tradecraft_db.db.models import Behavior, Embedding, EmbeddingModel, Report, ReportSection
from llm_tradecraft_db.db.models.search import EMBEDDING_DIMENSION, EMBEDDING_INDEX_PREFIX
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.llm import client

# Sent to learn which model the alias names.
PROBE = "probe"
PROBE_SECONDS = 60.0
# How long a drop waits for the jobs and searches that use the table.
LOCK_WAIT_SECONDS = 30.0
_DROP_LOCK = 4_815_162_344


class ModelProblem(Exception):
    """Why a model was not registered or dropped, in words for the operator."""


@dataclass(frozen=True)
class Listed:
    model_id: str
    # None for vectors of a model that is not registered: they are stored
    # and never searched.
    index_name: str | None
    vectors: int


def registered(session: Session) -> frozenset[str]:
    """The IDs of the models whose vectors may be stored."""
    return frozenset(session.scalars(select(EmbeddingModel.model_id)))


def hold(session: Session, model_id: str) -> bool:
    """Whether the model is registered. If it is, it stays so until this
    transaction ends: a drop waits for it.

    Called before the transaction writes to `embedding`, so that a drop,
    which holds the model's row and then waits for the table, is never
    waited on by one that holds the table.
    """
    return (
        session.scalar(
            select(EmbeddingModel.id)
            .where(EmbeddingModel.model_id == model_id)
            .with_for_update(read=True)
        )
        is not None
    )


def configured(settings: Settings | None = None) -> str:
    """The ID of the model the embedding alias names now, by asking it.

    Fails as `client.embed` does. Refuses an answer that names no model:
    the alias itself is then all there is to store, and vectors stored
    under an alias are mixed when the alias is pointed elsewhere.
    """
    settings = settings or get_settings()
    alias = settings.model_embedding
    answer = client.embed(
        alias=alias,
        texts=[PROBE],
        input_type="search_document",
        dimension=EMBEDDING_DIMENSION,
        timeout=PROBE_SECONDS,
        settings=settings,
    )
    if not answer.model_from_header and answer.model_id == alias:
        raise ModelProblem(
            f"The proxy did not say which model answered for the alias {alias}: "
            "its answer had no x-litellm-model-name header."
        )
    return answer.model_id


def register(session: Session, model_id: str) -> tuple[str, bool]:
    """Register the model and make its vector index, in this transaction.

    Returns the index's name, and whether the model was registered by this
    call rather than before it.
    """
    try:
        row_id = session.scalar(
            insert(EmbeddingModel)
            # The name is known once the row has its number.
            .values(model_id=model_id, index_name=func.concat("pending ", model_id))
            .on_conflict_do_nothing(index_elements=[EmbeddingModel.model_id])
            .returning(EmbeddingModel.id)
        )
        if row_id is None:
            name = session.scalar(
                select(EmbeddingModel.index_name).where(EmbeddingModel.model_id == model_id)
            )
            return name, False
        name = f"{EMBEDDING_INDEX_PREFIX}model_{row_id}"
        session.execute(
            text("UPDATE embedding_model SET index_name = :name WHERE id = :id"),
            {"name": name, "id": row_id},
        )
        # The model's ID is the proxy's text; the server quotes it.
        statement = session.scalar(
            text(
                "SELECT format('CREATE INDEX %I ON embedding USING hnsw"
                " (embedding vector_cosine_ops) WHERE model_id = %L',"
                " CAST(:name AS text), CAST(:model AS text))"
            ),
            {"name": name, "model": model_id},
        )
        session.execute(text(statement))
    except DBAPIError as error:
        raise _refused(error) from None
    return name, True


def drop(session: Session, model_id: str) -> tuple[int, bool]:
    """Delete the model's vectors, its index and its registration, in this
    transaction. Returns how many vectors went, and whether the model was
    registered.

    The caller has checked that the model is not the one in use.
    """
    try:
        queue.bound_waits(session, LOCK_WAIT_SECONDS)
        # Waits for the jobs that are storing vectors of this model; one
        # that comes after finds the model gone and stores nothing.
        row = session.scalar(
            select(EmbeddingModel).where(EmbeddingModel.model_id == model_id).with_for_update()
        )
        # The whole table, before a row of it is touched: a job storing
        # another model's vectors deletes rows of this one too, when it
        # replaces a report's sections, and the two would wait on each other.
        session.execute(text("LOCK TABLE embedding IN ACCESS EXCLUSIVE MODE"))
        vectors = session.execute(delete(Embedding).where(Embedding.model_id == model_id)).rowcount
        # The index is found by what it covers, not by the name in the row:
        # the application's role can write the row, and must not thereby
        # choose what the owner drops.
        names = session.scalars(
            text(
                "SELECT indexname FROM pg_indexes,"
                " (SELECT format('WHERE (model_id = %L::text)',"
                " CAST(:model AS text)) AS suffix) AS wanted"
                " WHERE schemaname = current_schema() AND tablename = 'embedding'"
                " AND starts_with(indexname, :prefix)"
                " AND right(indexdef, length(suffix)) = suffix"
            ).bindparams(prefix=EMBEDDING_INDEX_PREFIX, model=model_id)
        ).all()
        for name in names:
            statement = session.scalar(
                text("SELECT format('DROP INDEX %I', CAST(:name AS text))"), {"name": name}
            )
            session.execute(text(statement))
        if row is not None:
            session.delete(row)
            session.flush()
    except DBAPIError as error:
        raise _refused(error) from None
    return vectors, row is not None or bool(names)


def one_at_a_time(session: Session) -> None:
    """Make the drops wait for one another, to the end of the transaction.

    Called before the transaction reads `embedding`: two drops that have
    each read it would each wait for the other to let go of it.
    """
    session.execute(select(func.pg_advisory_xact_lock(_DROP_LOCK)))


def uncovered(session: Session, model_id: str) -> int:
    """How many published reports have a section or a behavior without a
    vector of the model, or no sections yet: what a backfill has still to
    do.
    """
    section = (
        select(ReportSection.id)
        .where(ReportSection.report_id == Report.id)
        .where(
            ~select(Embedding.id)
            .where(Embedding.report_section_id == ReportSection.id, Embedding.model_id == model_id)
            .exists()
        )
    )
    behavior = (
        select(Behavior.id)
        .where(Behavior.extraction_id == Report.active_extraction_id)
        .where(
            ~select(Embedding.id)
            .where(Embedding.behavior_id == Behavior.id, Embedding.model_id == model_id)
            .exists()
        )
    )
    return session.scalar(
        select(func.count())
        .select_from(Report)
        .where(
            Report.state == ReportState.READY,
            Report.active_extraction_id.is_not(None),
            section.exists()
            | behavior.exists()
            # Published before reports were indexed: the backfill makes
            # its sections.
            | ~select(ReportSection.id).where(ReportSection.report_id == Report.id).exists(),
        )
    )


def listing(session: Session) -> list[Listed]:
    """Every registered model and every model with vectors, by ID."""
    names = dict(
        tuple(row)
        for row in session.execute(select(EmbeddingModel.model_id, EmbeddingModel.index_name))
    )
    counts = dict(
        tuple(row)
        for row in session.execute(
            select(Embedding.model_id, func.count()).group_by(Embedding.model_id)
        )
    )
    return [
        Listed(model_id=model_id, index_name=names.get(model_id), vectors=counts.get(model_id, 0))
        for model_id in sorted(set(names) | set(counts))
    ]


def _refused(error: DBAPIError) -> ModelProblem:
    # 42501: insufficient privilege. The index is the table owner's to make.
    if getattr(error.orig, "sqlstate", None) == "42501":
        return ModelProblem(
            "The database role of this command does not own the embedding table. "
            "Run it as the owner (DATABASE_URL), not as the application's role."
        )
    if getattr(error.orig, "sqlstate", None) == "55P03":
        return ModelProblem("The embedding table is in use. Try again in a moment.")
    return ModelProblem(f"The database refused: {str(error.orig).strip().splitlines()[0]}")
