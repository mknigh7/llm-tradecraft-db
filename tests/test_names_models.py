"""What the database holds for names decided by a model (design 6.4)."""

from datetime import UTC, datetime

from helpers import make_entity, make_extraction, make_report, rejected
from sqlalchemy import text
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import AliasSource, EntityKind, EntitySource
from llm_tradecraft_db.db.models import EntityAlias, EntityMention, RejectedName


def test_a_rejected_name_is_one_per_kind_ignoring_case(session: Session) -> None:
    session.add(RejectedName(kind=EntityKind.TOOL, name="PowerShell", created_by="ltdb_x"))
    # The same name under another kind is another statement.
    session.add(RejectedName(kind=EntityKind.MALWARE, name="PowerShell", created_by="ltdb_x"))
    session.flush()
    with rejected(session, "uq_rejected_name_kind_name"):
        session.add(RejectedName(kind=EntityKind.TOOL, name="powershell", created_by="ltdb_x"))
        session.flush()
    with rejected(session, "ck_rejected_name_kind"):
        session.add(RejectedName(kind="campaign", name="PowerShell", created_by="ltdb_x"))
        session.flush()


def test_an_entity_and_its_alias_may_be_a_models(session: Session) -> None:
    entity = make_entity(session, EntityKind.MALWARE, "EggStreme", source=EntitySource.MODEL)
    entity.aliases.append(EntityAlias(alias="EggStremeAgent", source=AliasSource.MODEL))
    session.flush()
    with rejected(session, "ck_entity_source"):
        make_entity(session, EntityKind.MALWARE, "Other", source="feed")
    with rejected(session, "ck_entity_alias_source"):
        entity.aliases.append(EntityAlias(alias="Third", source="feed"))
        session.flush()


def test_a_mention_keeps_a_models_answer_and_when_it_was_reopened(session: Session) -> None:
    extraction = make_extraction(session, make_report(session))

    def mention(**fields: object) -> EntityMention:
        row = EntityMention(
            extraction_id=extraction.id,
            report_id=extraction.report_id,
            surface_text="EggStreme",
            entity_kind=EntityKind.MALWARE,
            start_line=1,
            end_line=1,
            **fields,
        )
        session.add(row)
        session.flush()
        return row

    plain = mention()
    assert (plain.suggestion, plain.reopened_at) == (None, None)
    reopened = datetime(2026, 11, 20, 9, 30, tzinfo=UTC)
    answered = mention(suggestion={"decision": "new", "confidence": "high"})
    answered.reopened_at = reopened
    session.flush()
    session.refresh(answered)
    assert answered.suggestion == {"decision": "new", "confidence": "high"}
    assert answered.reopened_at == reopened
    # Taking the answer away stores no answer, not a JSON null.
    answered.suggestion = None
    session.flush()
    assert session.scalar(
        text("SELECT suggestion IS NULL FROM entity_mention WHERE id = :id"), {"id": answered.id}
    )
    with rejected(session, "ck_entity_mention_suggestion_is_object"):
        mention(suggestion=["new"])
