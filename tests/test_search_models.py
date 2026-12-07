import pytest
from helpers import (
    check_deferred_constraints,
    count,
    make_behavior,
    make_extraction,
    make_report,
    rejected,
)
from sqlalchemy import func, insert, select
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import EntityKind, TechnicalDetailKind
from llm_tradecraft_db.db.models import (
    Behavior,
    Embedding,
    EntityMention,
    Figure,
    Report,
    ReportSection,
    TechnicalDetail,
)
from llm_tradecraft_db.db.models.search import EMBEDDING_DIMENSION, MIGRATED_EMBEDDING_MODELS

COHERE = MIGRATED_EMBEDDING_MODELS["cohere"]
TITAN = MIGRATED_EMBEDDING_MODELS["titan"]


def vector(*leading: float) -> list[float]:
    return [*leading, *([0.0] * (EMBEDDING_DIMENSION - len(leading)))]


def make_section(session: Session, report: Report, ordinal: int = 1, **fields: object):
    defaults = {
        "report_id": report.id,
        "ordinal": ordinal,
        "heading": "Persistence",
        "start_line": 1,
        "end_line": 2,
        "text": "The actor registered scheduled tasks that ran at logon.",
    }
    section = ReportSection(**(defaults | fields))
    session.add(section)
    session.flush()
    return section


def matches(session: Session, model: type, query: str, config: str = "english") -> int:
    return session.scalar(
        select(func.count())
        .select_from(model)
        .where(model.search_vector.op("@@")(func.plainto_tsquery(config, query)))
    )


def test_section_constraints(session: Session) -> None:
    report = make_report(session)
    make_section(session, report, 1)

    with rejected(session, "uq_report_section_report_id_ordinal"):
        make_section(session, report, 1)
    with rejected(session, "ck_report_section_line_range_valid"):
        make_section(session, report, 2, start_line=5, end_line=4)
    with rejected(session, "ck_report_section_ordinal_positive"):
        make_section(session, report, 0)


def test_section_text_and_heading_are_searchable(session: Session) -> None:
    report = make_report(session)
    section = make_section(session, report)
    make_section(session, report, 2, heading=None, text="Credentials were dumped from LSASS.")

    # Stemmed: "task" finds "tasks", "registering" finds "registered".
    assert matches(session, ReportSection, "registering task") == 1
    assert matches(session, ReportSection, "persistence") == 1
    assert matches(session, ReportSection, "lsass credentials") == 1
    assert matches(session, ReportSection, "ransomware") == 0

    # The index follows the text; it is generated, not maintained by hand.
    section.text = "The actor deployed ransomware."
    session.flush()
    assert matches(session, ReportSection, "ransomware") == 1
    assert matches(session, ReportSection, "task") == 0


def test_evidence_and_figures_are_searchable(session: Session) -> None:
    report = make_report(session)
    figure = report.figures[0]
    figure.caption = "Figure 3"
    figure.ocr_text = "powershell -enc SQBFAFgA"
    extraction = make_extraction(session, report)
    make_behavior(session, extraction)
    extraction.technical_details.append(
        TechnicalDetail(
            kind=TechnicalDetailKind.COMMAND_LINE,
            value="schtasks /create /tn Updater /sc onlogon",
            start_line=1,
            end_line=1,
        )
    )
    extraction.mentions.append(
        EntityMention(
            surface_text="Midnight Blizzard", entity_kind=EntityKind.ACTOR, start_line=1, end_line=1
        )
    )
    session.flush()

    assert matches(session, Behavior, "scheduled tasks persistence") == 1
    assert matches(session, Figure, "powershell") == 1
    assert matches(session, Figure, "figure") == 1
    # Technical details and names are matched as written, not stemmed.
    assert matches(session, TechnicalDetail, "schtasks onlogon", "simple") == 1
    assert matches(session, TechnicalDetail, "schtask", "simple") == 0
    assert matches(session, EntityMention, "midnight blizzard", "simple") == 1


def test_embedding_belongs_to_exactly_one_unit(session: Session) -> None:
    report = make_report(session)
    section = make_section(session, report)
    behavior = make_behavior(session, make_extraction(session, report))

    def embedding(**fields: object) -> Embedding:
        defaults = {"model_id": COHERE, "dimension": EMBEDDING_DIMENSION, "embedding": vector(1.0)}
        return Embedding(**(defaults | fields))

    session.add_all([embedding(report_section_id=section.id), embedding(behavior_id=behavior.id)])
    session.flush()

    with rejected(session, "ck_embedding_one_unit"):
        session.add(embedding())
    with rejected(session, "ck_embedding_one_unit"):
        session.add(embedding(report_section_id=section.id, behavior_id=behavior.id))
    with rejected(session, "ck_embedding_dimension_matches"):
        session.add(embedding(behavior_id=behavior.id, model_id=TITAN, dimension=512))


def test_embedding_is_unique_per_unit_and_model(session: Session) -> None:
    report = make_report(session)
    section = make_section(session, report)

    def embedding(model_id: str) -> Embedding:
        return Embedding(
            report_section_id=section.id,
            model_id=model_id,
            dimension=EMBEDDING_DIMENSION,
            embedding=vector(1.0),
        )

    # Two models side by side, as during a model change.
    session.add_all([embedding(COHERE), embedding(TITAN)])
    session.flush()

    with rejected(session, "uq_embedding_report_section_id_model_id_dimension"):
        session.add(embedding(COHERE))


def test_embedding_width_is_fixed(session: Session) -> None:
    report = make_report(session)
    section = make_section(session, report)

    with pytest.raises(DBAPIError, match="expected 1024 dimensions"), session.begin_nested():
        session.execute(
            insert(Embedding).values(
                report_section_id=section.id,
                model_id=COHERE,
                dimension=3,
                embedding=[1.0, 0.0, 0.0],
            )
        )


def test_nearest_neighbour_search_within_one_model(session: Session) -> None:
    report = make_report(session)
    sections = [make_section(session, report, ordinal) for ordinal in (1, 2, 3)]
    vectors = [vector(1.0, 0.0), vector(0.7, 0.7), vector(0.0, 1.0)]
    for section, embedding in zip(sections, vectors, strict=True):
        session.add(
            Embedding(
                report_section_id=section.id,
                model_id=COHERE,
                dimension=EMBEDDING_DIMENSION,
                embedding=embedding,
            )
        )
    # Another model's vector for the same section must not appear in results.
    session.add(
        Embedding(
            report_section_id=sections[2].id,
            model_id=TITAN,
            dimension=EMBEDDING_DIMENSION,
            embedding=vector(1.0, 0.0),
        )
    )
    session.flush()

    nearest = session.scalars(
        select(Embedding.report_section_id)
        .where(Embedding.model_id == COHERE)
        .order_by(Embedding.embedding.cosine_distance(vector(0.9, 0.1)))
    ).all()
    assert nearest == [section.id for section in sections]


def test_deleting_a_report_removes_its_index_units(session: Session) -> None:
    keep = make_report(session, "keep.pdf")
    make_section(session, keep)

    report = make_report(session)
    section = make_section(session, report)
    behavior = make_behavior(session, make_extraction(session, report))
    for unit in ({"report_section_id": section.id}, {"behavior_id": behavior.id}):
        session.add(
            Embedding(model_id=COHERE, dimension=EMBEDDING_DIMENSION, embedding=vector(1.0), **unit)
        )
    session.flush()

    session.delete(report)
    check_deferred_constraints(session)

    assert count(session, ReportSection) == 1
    assert count(session, Embedding) == 0
