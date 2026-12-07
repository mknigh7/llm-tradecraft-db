from datetime import UTC, datetime

from helpers import (
    check_deferred_constraints,
    count,
    make_behavior,
    make_extraction,
    make_report,
    rejected,
)
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import (
    BehaviorClassification,
    Confidence,
    EntityKind,
    JobKind,
    TechnicalDetailKind,
)
from llm_tradecraft_db.db.models import (
    Behavior,
    BehaviorSource,
    EntityMention,
    Extraction,
    Figure,
    Job,
    Report,
    TechnicalDetail,
)


def test_evidence_inherits_report_from_its_parent(session: Session) -> None:
    report = make_report(session)
    extraction = make_extraction(session, report)
    behavior = make_behavior(session, extraction)
    behavior.sources.append(BehaviorSource(start_line=1, end_line=2))
    extraction.mentions.append(
        EntityMention(
            surface_text="Cozy Bear", entity_kind=EntityKind.ACTOR, start_line=1, end_line=1
        )
    )
    session.flush()
    session.refresh(behavior)

    assert behavior.report_id == report.id
    assert behavior.sources[0].report_id == report.id
    assert (behavior.verified, behavior.uncertainties) == (False, [])
    mention = extraction.mentions[0]
    session.refresh(mention)
    assert (mention.report_id, mention.status, mention.candidates) == (report.id, "unresolved", [])


def test_active_extraction_must_belong_to_the_report(session: Session) -> None:
    report = make_report(session)
    other = make_report(session, "b.pdf")
    own = make_extraction(session, report)
    foreign = make_extraction(session, other)

    with rejected(session, "fk_report_active_extraction"):
        report.active_extraction_id = foreign.id

    report.active_extraction_id = own.id
    session.flush()


def test_active_extraction_can_be_replaced_by_a_newer_one(session: Session) -> None:
    report = make_report(session)
    first = make_extraction(session, report)
    report.active_extraction_id = first.id
    session.flush()
    make_behavior(session, first)

    second = make_extraction(session, report)
    report.active_extraction_id = second.id
    session.flush()

    # Superseded evidence is retained.
    assert count(session, Extraction) == 2
    assert count(session, Behavior) == 1


def test_behavior_ordinal_is_unique_per_extraction(session: Session) -> None:
    report = make_report(session)
    extraction = make_extraction(session, report)
    make_behavior(session, extraction, ordinal=1)
    make_behavior(session, make_extraction(session, report), ordinal=1)

    with rejected(session, "uq_behavior_extraction_id_ordinal"):
        session.add(
            Behavior(
                extraction_id=extraction.id,
                report_id=report.id,
                ordinal=1,
                statement="again",
                classification=BehaviorClassification.INFERRED,
                confidence=Confidence.LOW,
            )
        )


def test_behavior_vocabularies_are_enforced(session: Session) -> None:
    extraction = make_extraction(session, make_report(session))

    def behavior(**fields: object) -> Behavior:
        defaults = {
            "extraction_id": extraction.id,
            "report_id": extraction.report_id,
            "ordinal": 1,
            "statement": "The actor dumped credentials.",
            "classification": BehaviorClassification.INFERRED,
            "confidence": Confidence.LOW,
        }
        return Behavior(**(defaults | fields))

    with rejected(session, "ck_behavior_classification"):
        session.add(behavior(classification="guessed"))
    with rejected(session, "ck_behavior_confidence"):
        session.add(behavior(confidence="certain"))
    with rejected(session, "ck_behavior_uncertainties_is_array"):
        session.add(behavior(uncertainties={"not": "a list"}))


def test_evidence_content_is_frozen(session: Session) -> None:
    report = make_report(session)
    job = Job(kind=JobKind.EXTRACTION)
    other_job = Job(kind=JobKind.EXTRACTION)
    session.add_all([job, other_job])
    session.flush()
    extraction = make_extraction(session, report, job_id=job.id)
    behavior = make_behavior(session, extraction)
    source = BehaviorSource(start_line=1, end_line=1)
    behavior.sources.append(source)
    detail = TechnicalDetail(
        kind=TechnicalDetailKind.FILE_PATH, value="C:\\Temp\\a.dll", start_line=1, end_line=1
    )
    mention = EntityMention(
        surface_text="Cozy Bear", entity_kind=EntityKind.ACTOR, start_line=1, end_line=1
    )
    extraction.technical_details.append(detail)
    extraction.mentions.append(mention)
    session.flush()

    with rejected(session, "extraction rows are immutable"):
        extraction.document = {"behaviors": ["rewritten"]}
    with rejected(session, "extraction rows are immutable"):
        extraction.model_id = "another-model"
    # The job link cannot be repointed, or dropped while the job exists.
    with rejected(session, "extraction rows are immutable"):
        extraction.job_id = other_job.id
    with rejected(session, "extraction rows are immutable"):
        extraction.job_id = None
    with rejected(session, "behavior content is frozen"):
        behavior.statement = "Something else happened."
    with rejected(session, "behavior content is frozen"):
        behavior.classification = BehaviorClassification.INFERRED
    with rejected(session, "behavior_source rows are immutable"):
        source.end_line = 3
    with rejected(session, "technical_detail rows are immutable"):
        detail.value = "C:\\Temp\\b.dll"
    with rejected(session, "entity_mention content is frozen"):
        mention.surface_text = "APT29"

    # Operator-facing fields stay editable.
    behavior.verified = True
    behavior.verified_at = datetime.now(UTC)
    mention.status = "rejected"
    session.flush()


def test_evidence_is_deleted_only_with_its_report(session: Session) -> None:
    report = make_report(session)
    first = make_extraction(session, report)
    behavior = make_behavior(session, first)
    behavior.sources.append(BehaviorSource(start_line=1, end_line=1))
    first.technical_details.append(
        TechnicalDetail(
            kind=TechnicalDetailKind.FILE_PATH, value="C:\\Temp\\a.dll", start_line=1, end_line=1
        )
    )
    first.mentions.append(
        EntityMention(
            surface_text="Cozy Bear", entity_kind=EntityKind.ACTOR, start_line=1, end_line=1
        )
    )
    # A superseded extraction is protected like the active one.
    report.active_extraction_id = make_extraction(session, report).id
    session.flush()

    for model in (BehaviorSource, TechnicalDetail, EntityMention, Behavior):
        with rejected(session, f"{model.__tablename__} rows are deleted only with their report"):
            session.execute(delete(model).where(model.report_id == report.id))
    with rejected(session, "extraction rows are deleted only with their report"):
        session.execute(delete(Extraction).where(Extraction.id == first.id))

    session.delete(report)
    check_deferred_constraints(session)
    assert (count(session, Extraction), count(session, Behavior)) == (0, 0)


def test_verified_flag_needs_a_timestamp(session: Session) -> None:
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))

    with rejected(session, "ck_behavior_verified_has_timestamp"):
        behavior.verified = True

    behavior.verified = True
    behavior.verified_at = datetime.now(UTC)
    behavior.verified_by_key_prefix = "op_1234"
    session.flush()


def test_source_cites_a_line_range_or_a_figure(session: Session) -> None:
    report = make_report(session)
    figure = report.figures[0]
    behavior = make_behavior(session, make_extraction(session, report))

    def source(**location: int) -> BehaviorSource:
        return BehaviorSource(behavior_id=behavior.id, report_id=report.id, **location)

    session.add_all([source(start_line=2, end_line=2), source(figure_id=figure.id)])
    session.flush()

    with rejected(session, "ck_behavior_source_one_source_location"):
        session.add(source())
    with rejected(session, "ck_behavior_source_one_source_location"):
        session.add(source(start_line=1, end_line=1, figure_id=figure.id))
    with rejected(session, "ck_behavior_source_line_range_complete"):
        session.add(source(start_line=1))
    with rejected(session, "ck_behavior_source_line_range_valid"):
        session.add(source(start_line=3, end_line=2))
    with rejected(session, "ck_behavior_source_line_range_valid"):
        session.add(source(start_line=0, end_line=2))


def test_cited_figure_must_be_in_the_same_report(session: Session) -> None:
    report = make_report(session)
    other = make_report(session, "b.pdf")
    extraction = make_extraction(session, report)
    behavior = make_behavior(session, extraction)
    foreign_figure = other.figures[0].id

    with rejected(session, "fk_behavior_source_figure_id_report_id_figure"):
        session.add(
            BehaviorSource(behavior_id=behavior.id, report_id=report.id, figure_id=foreign_figure)
        )
    with rejected(session, "fk_entity_mention_figure_id_report_id_figure"):
        extraction.mentions.append(
            EntityMention(
                surface_text="Mimikatz", entity_kind=EntityKind.TOOL, figure_id=foreign_figure
            )
        )


def test_source_cannot_claim_a_different_report_than_its_behavior(session: Session) -> None:
    report = make_report(session)
    other = make_report(session, "b.pdf")
    behavior = make_behavior(session, make_extraction(session, report))

    with rejected(session, "fk_behavior_source_behavior_id_report_id_behavior"):
        session.add(
            BehaviorSource(behavior_id=behavior.id, report_id=other.id, start_line=1, end_line=1)
        )


def test_technical_detail_behavior_must_share_its_extraction(session: Session) -> None:
    report = make_report(session)
    first = make_extraction(session, report)
    second = make_extraction(session, report)
    behavior = make_behavior(session, first)

    def detail(**fields: object) -> TechnicalDetail:
        defaults = {
            "kind": TechnicalDetailKind.COMMAND_LINE,
            "value": "schtasks /create /tn Updater /tr C:\\Users\\Public\\u.exe",
            "start_line": 2,
            "end_line": 2,
        }
        return TechnicalDetail(**(defaults | fields))

    first.technical_details.append(detail(behavior_id=behavior.id, platform="Windows"))
    # A detail may belong to the report's extraction without a behavior.
    first.technical_details.append(detail())
    session.flush()

    with rejected(session, "fk_technical_detail_behavior_id_extraction_id_behavior"):
        second.technical_details.append(detail(behavior_id=behavior.id))
    with rejected(session, "ck_technical_detail_kind"):
        first.technical_details.append(detail(kind="ip_address"))
    with rejected(session, "ck_technical_detail_one_source_location"):
        first.technical_details.append(
            TechnicalDetail(kind=TechnicalDetailKind.FILE_PATH, value="C:\\Temp\\a.dll")
        )


def test_mention_vocabularies_are_enforced(session: Session) -> None:
    report = make_report(session)
    extraction = make_extraction(session, report)

    with rejected(session, "ck_entity_mention_entity_kind"):
        extraction.mentions.append(
            EntityMention(surface_text="FIN7", entity_kind="campaign", start_line=1, end_line=1)
        )
    with rejected(session, "ck_entity_mention_status"):
        extraction.mentions.append(
            EntityMention(
                surface_text="FIN7",
                entity_kind=EntityKind.ACTOR,
                status="pending",
                start_line=1,
                end_line=1,
            )
        )


def test_deleting_a_report_removes_all_its_evidence(session: Session) -> None:
    keep = make_report(session, "keep.pdf")
    make_behavior(session, make_extraction(session, keep))

    report = make_report(session)
    figure = report.figures[0]
    job = Job(kind=JobKind.EXTRACTION)
    report.jobs.append(job)
    session.flush()
    extraction = make_extraction(session, report, job_id=job.id)
    behavior = make_behavior(session, extraction)
    behavior.sources.append(BehaviorSource(start_line=1, end_line=1))
    behavior.sources.append(BehaviorSource(figure_id=figure.id))
    extraction.technical_details.append(
        TechnicalDetail(
            behavior_id=behavior.id,
            kind=TechnicalDetailKind.REGISTRY_KEY,
            value="HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
            figure_id=figure.id,
        )
    )
    extraction.mentions.append(
        EntityMention(surface_text="Cozy Bear", entity_kind=EntityKind.ACTOR, figure_id=figure.id)
    )
    report.active_extraction_id = extraction.id
    session.flush()

    session.delete(report)
    check_deferred_constraints(session)

    assert session.scalars(select(Report.id)).all() == [keep.id]
    assert count(session, Extraction) == 1
    assert count(session, Behavior) == 1
    assert count(session, BehaviorSource) == 0
    assert count(session, TechnicalDetail) == 0
    assert count(session, EntityMention) == 0
    assert count(session, Figure) == 1


def test_cited_figure_cannot_be_deleted_on_its_own(session: Session) -> None:
    report = make_report(session)
    figure = report.figures[0]
    behavior = make_behavior(session, make_extraction(session, report))
    behavior.sources.append(BehaviorSource(figure_id=figure.id))
    session.flush()

    with rejected(session, "fk_behavior_source_figure_id_report_id_figure"):
        session.execute(delete(Figure).where(Figure.id == figure.id))


def test_deleting_a_job_keeps_its_extraction(session: Session) -> None:
    report = make_report(session)
    job = Job(kind=JobKind.EXTRACTION)
    session.add(job)
    session.flush()
    extraction = make_extraction(session, report, job_id=job.id)

    session.delete(job)
    session.flush()
    session.refresh(extraction)
    assert extraction.job_id is None
