from datetime import UTC, datetime

from helpers import (
    check_deferred_constraints,
    count,
    make_behavior,
    make_entity,
    make_extraction,
    make_report,
    make_technique,
    make_version,
    rejected,
)
from sqlalchemy import delete
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import (
    Confidence,
    EntityKind,
    MappingClassification,
    MappingRunKind,
    MentionStatus,
)
from llm_tradecraft_db.db.models import (
    AttackVersion,
    Behavior,
    BehaviorProcedure,
    BehaviorTechnique,
    BehaviorTool,
    Entity,
    EntityMention,
    Extraction,
    MappingRun,
    Procedure,
    Report,
    ReportEntity,
    Technique,
)


def make_run(session: Session, extraction: Extraction, version: AttackVersion) -> MappingRun:
    run = MappingRun(
        extraction_id=extraction.id,
        report_id=extraction.report_id,
        attack_version_id=version.id,
        kind=MappingRunKind.MODEL,
        prompt_version="m1",
        model_alias="mapping",
        model_id="provider.model-v1",
    )
    session.add(run)
    session.flush()
    return run


def mapping(run: MappingRun, behavior: Behavior, technique: Technique, **fields: object):
    defaults = {
        "behavior_id": behavior.id,
        "extraction_id": behavior.extraction_id,
        "mapping_run_id": run.id,
        "attack_version_id": technique.attack_version_id,
        "technique_id": technique.id,
        "classification": MappingClassification.SUPPORTED,
        "confidence": Confidence.HIGH,
    }
    return BehaviorTechnique(**(defaults | fields))


def make_mention(
    session: Session, extraction: Extraction, text: str, kind: str = EntityKind.ACTOR
) -> EntityMention:
    mention = EntityMention(surface_text=text, entity_kind=kind, start_line=1, end_line=1)
    extraction.mentions.append(mention)
    session.flush()
    return mention


def resolve(session: Session, mention: EntityMention, entity: Entity) -> None:
    mention.entity_id, mention.resolved_kind = entity.id, entity.kind
    mention.status = MentionStatus.RESOLVED
    mention.resolved_at = datetime.now(UTC)
    session.flush()


def tool_link(behavior: Behavior, entity: Entity, **fields: object) -> BehaviorTool:
    return BehaviorTool(
        behavior_id=behavior.id,
        extraction_id=behavior.extraction_id,
        entity_id=entity.id,
        **fields,
    )


def test_model_mapping_run_records_its_model(session: Session) -> None:
    extraction = make_extraction(session, make_report(session))
    version = make_version(session)

    def run(**fields: object) -> MappingRun:
        return MappingRun(
            extraction_id=extraction.id,
            report_id=extraction.report_id,
            attack_version_id=version.id,
            **fields,
        )

    session.add(run(kind=MappingRunKind.UPGRADE_REMAP))
    session.flush()
    with rejected(session, "ck_mapping_run_model_run_records_model"):
        session.add(run(kind=MappingRunKind.MODEL, prompt_version="m1"))
    with rejected(session, "ck_mapping_run_kind"):
        session.add(run(kind="manual"))


def test_mapping_stays_within_one_extraction_and_one_version(session: Session) -> None:
    report = make_report(session)
    extraction = make_extraction(session, report)
    other_extraction = make_extraction(session, report)
    behavior = make_behavior(session, extraction)
    v16 = make_version(session, "16.1")
    v17 = make_version(session, "17.0")
    technique = make_technique(session, v16)
    newer_technique = make_technique(session, v17)
    run = make_run(session, extraction, v16)
    other_run = make_run(session, other_extraction, v16)

    session.add(mapping(run, behavior, technique))
    session.flush()

    # A run over another extraction cannot map this behavior.
    with rejected(session, "fk_behavior_technique_run"):
        session.add(mapping(other_run, behavior, technique, is_active=False))
    # A run against v16 cannot record a v17 technique.
    with rejected(session, "fk_behavior_technique_run"):
        session.add(mapping(run, behavior, newer_technique))
    with rejected(session, "fk_behavior_technique_technique"):
        session.add(mapping(run, behavior, newer_technique, attack_version_id=v16.id))


def test_remap_keeps_the_superseded_mapping(session: Session) -> None:
    extraction = make_extraction(session, make_report(session))
    behavior = make_behavior(session, extraction)
    v16 = make_version(session, "16.1")
    v17 = make_version(session, "17.0")
    old_technique = make_technique(session, v16)
    new_technique = make_technique(session, v17)
    first = mapping(make_run(session, extraction, v16), behavior, old_technique)
    session.add(first)
    session.flush()

    with rejected(session, "uq_behavior_technique_active"):
        session.add(mapping(make_run(session, extraction, v16), behavior, old_technique))

    first.is_active = False
    session.flush()
    # The same technique can be mapped again once the earlier row is inactive.
    session.add(mapping(make_run(session, extraction, v16), behavior, old_technique))
    remap = MappingRun(
        extraction_id=extraction.id,
        report_id=extraction.report_id,
        attack_version_id=v17.id,
        kind=MappingRunKind.UPGRADE_REMAP,
    )
    session.add(remap)
    session.flush()
    remapped = mapping(remap, behavior, new_technique, remapped_from_id=first.id, needs_review=True)
    session.add(remapped)
    session.flush()

    assert count(session, BehaviorTechnique) == 3


def test_attack_version_with_mappings_cannot_be_deleted(session: Session) -> None:
    extraction = make_extraction(session, make_report(session))
    behavior = make_behavior(session, extraction)
    version = make_version(session)
    technique = make_technique(session, version)
    session.add(mapping(make_run(session, extraction, version), behavior, technique))
    session.flush()

    with rejected(session, "fk_"):
        session.execute(delete(AttackVersion).where(AttackVersion.id == version.id))


def test_resolved_mention_needs_an_entity_of_its_kind(session: Session) -> None:
    extraction = make_extraction(session, make_report(session))
    mention = make_mention(session, extraction, "Cozy Bear")
    actor = make_entity(session, EntityKind.ACTOR, "APT29")
    tool = make_entity(session, EntityKind.TOOL, "Cozy Bear")

    with rejected(session, "ck_entity_mention_resolved_has_entity"):
        mention.status = MentionStatus.RESOLVED
    with rejected(session, "ck_entity_mention_resolved_has_entity"):
        mention.entity_id, mention.resolved_kind = actor.id, "actor"
    # The kind of the entity is written with it, and is the entity's.
    with rejected(session, "ck_entity_mention_resolved_kind_with_entity"):
        mention.entity_id = actor.id
        mention.status = MentionStatus.RESOLVED
    with rejected(session, "ck_entity_mention_resolved_kind_with_entity"):
        mention.resolved_kind = "actor"
    with rejected(session, "fk_entity_mention_entity"):
        mention.entity_id, mention.resolved_kind = tool.id, "actor"
        mention.status = MentionStatus.RESOLVED
    # An actor's name is never given to software.
    for kind in ("tool", "malware"):
        with rejected(session, "ck_entity_mention_resolved_kind_fits"):
            mention.entity_id, mention.resolved_kind = tool.id, kind
            mention.status = MentionStatus.RESOLVED

    resolve(session, mention, actor)


def test_a_tool_name_may_go_to_malware_and_the_reverse_and_never_to_an_actor(
    session: Session,
) -> None:
    extraction = make_extraction(session, make_report(session))
    actor = make_entity(session, EntityKind.ACTOR, "Black Basta")
    entities = {
        kind: make_entity(session, kind, "Black Basta")
        for kind in (EntityKind.TOOL, EntityKind.MALWARE)
    }
    for taken_as in entities:
        for kind, entity in entities.items():
            mention = make_mention(session, extraction, "Black Basta", taken_as)
            resolve(session, mention, entity)
            assert (mention.entity_kind, mention.resolved_kind) == (taken_as, kind)
        mention = make_mention(session, extraction, "Black Basta", taken_as)
        with rejected(session, "ck_entity_mention_resolved_kind_fits"):
            resolve(session, mention, actor)


def test_report_entity_link_follows_its_mention(session: Session) -> None:
    report = make_report(session)
    other = make_report(session, "b.pdf")
    extraction = make_extraction(session, report)
    mention = make_mention(session, extraction, "Cozy Bear")
    apt29 = make_entity(session, EntityKind.ACTOR, "APT29")
    apt28 = make_entity(session, EntityKind.ACTOR, "APT28")

    def link(**fields: object) -> ReportEntity:
        defaults = {"report_id": report.id, "entity_id": apt29.id, "mention_id": mention.id}
        return ReportEntity(**(defaults | fields))

    # No link before the mention is resolved.
    with rejected(session, "fk_report_entity_mention"):
        session.add(link())

    resolve(session, mention, apt29)
    with rejected(session, "fk_report_entity_mention"):
        session.add(link(entity_id=apt28.id))
    with rejected(session, "fk_report_entity_mention"):
        session.add(link(report_id=other.id))

    session.add(link(confidence=Confidence.MEDIUM))
    session.flush()
    with rejected(session, "uq_report_entity_mention_id"):
        session.add(link())
    # The mention cannot be unresolved while a link depends on it.
    with rejected(session, "fk_report_entity_mention"):
        mention.entity_id = mention.resolved_kind = None
        mention.status = MentionStatus.UNRESOLVED


def test_operator_can_link_an_entity_without_a_mention(session: Session) -> None:
    report = make_report(session)
    apt29 = make_entity(session, EntityKind.ACTOR, "APT29")

    with rejected(session, "ck_report_entity_has_provenance"):
        session.add(ReportEntity(report_id=report.id, entity_id=apt29.id))

    session.add(
        ReportEntity(report_id=report.id, entity_id=apt29.id, asserted_by_key_prefix="op_1")
    )
    session.flush()
    with rejected(session, "uq_report_entity_operator_link"):
        session.add(
            ReportEntity(report_id=report.id, entity_id=apt29.id, asserted_by_key_prefix="op_2")
        )


def test_linked_entity_cannot_be_deleted(session: Session) -> None:
    report = make_report(session)
    apt29 = make_entity(session, EntityKind.ACTOR, "APT29")
    session.add(
        ReportEntity(report_id=report.id, entity_id=apt29.id, asserted_by_key_prefix="op_1")
    )
    session.flush()

    with rejected(session, "fk_report_entity_entity_id_entity"):
        session.execute(delete(Entity).where(Entity.id == apt29.id))


def test_behavior_tool_only_accepts_tools(session: Session) -> None:
    behavior = make_behavior(session, make_extraction(session, make_report(session)))
    tool = make_entity(session, EntityKind.TOOL, "Mimikatz")
    actor = make_entity(session, EntityKind.ACTOR, "APT29")

    session.add(tool_link(behavior, tool, asserted_by_key_prefix="op_1"))
    session.flush()

    with rejected(session, "fk_behavior_tool_entity"):
        session.add(tool_link(behavior, actor, asserted_by_key_prefix="op_1"))
    with rejected(session, "ck_behavior_tool_entity_is_tool"):
        session.add(
            tool_link(behavior, actor, entity_kind=EntityKind.ACTOR, asserted_by_key_prefix="op_1")
        )
    with rejected(session, "ck_behavior_tool_has_provenance"):
        other = make_entity(session, EntityKind.TOOL, "PsExec")
        session.add(tool_link(behavior, other))


def test_tool_link_extraction_must_be_its_behaviors(session: Session) -> None:
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))
    other_extraction = make_extraction(session, report)
    tool = make_entity(session, EntityKind.TOOL, "Mimikatz")

    with rejected(session, "fk_behavior_tool_behavior"):
        session.add(
            BehaviorTool(
                behavior_id=behavior.id,
                extraction_id=other_extraction.id,
                entity_id=tool.id,
                asserted_by_key_prefix="op_1",
            )
        )


def test_tool_link_follows_its_mention(session: Session) -> None:
    report = make_report(session)
    other = make_report(session, "b.pdf")
    extraction = make_extraction(session, report)
    behavior = make_behavior(session, extraction)
    mimikatz = make_entity(session, EntityKind.TOOL, "Mimikatz")
    psexec = make_entity(session, EntityKind.TOOL, "PsExec")
    mention = make_mention(session, extraction, "mimikatz", EntityKind.TOOL)
    foreign_mention = make_mention(
        session, make_extraction(session, other), "mimikatz", EntityKind.TOOL
    )
    resolve(session, foreign_mention, mimikatz)

    # Not before the mention is resolved.
    with rejected(session, "fk_behavior_tool_mention"):
        session.add(tool_link(behavior, mimikatz, mention_id=mention.id))
    resolve(session, mention, mimikatz)
    # Not to a different tool than the mention resolved to.
    with rejected(session, "fk_behavior_tool_mention"):
        session.add(tool_link(behavior, psexec, mention_id=mention.id))
    # Not from a mention in another report's extraction.
    with rejected(session, "fk_behavior_tool_mention"):
        session.add(tool_link(behavior, mimikatz, mention_id=foreign_mention.id))

    session.add(tool_link(behavior, mimikatz, mention_id=mention.id))
    session.flush()

    # Deleting the unrelated report leaves the link alone.
    session.delete(other)
    check_deferred_constraints(session)
    assert count(session, BehaviorTool) == 1


def test_remap_lineage_stays_within_one_behavior(session: Session) -> None:
    extraction = make_extraction(session, make_report(session))
    first_behavior = make_behavior(session, extraction, ordinal=1)
    second_behavior = make_behavior(session, extraction, ordinal=2)
    version = make_version(session)
    technique = make_technique(session, version, "T1053")
    other_technique = make_technique(session, version, "T1059")
    run = make_run(session, extraction, version)
    original = mapping(run, first_behavior, technique)
    session.add(original)
    session.flush()

    with rejected(session, "fk_behavior_technique_remapped_from"):
        session.add(mapping(run, second_behavior, technique, remapped_from_id=original.id))
    with rejected(session, "ck_behavior_technique_not_remapped_from_itself"):
        original.remapped_from_id = original.id

    session.add(mapping(run, first_behavior, other_technique, remapped_from_id=original.id))
    check_deferred_constraints(session)
    # A mapping that others were remapped from cannot be deleted on its own.
    with rejected(session, "fk_behavior_technique_remapped_from"):
        session.execute(delete(BehaviorTechnique).where(BehaviorTechnique.id == original.id))


def test_attack_version_with_a_mapping_run_cannot_be_deleted(session: Session) -> None:
    extraction = make_extraction(session, make_report(session))
    version = make_version(session)
    make_run(session, extraction, version)

    with rejected(session, "fk_mapping_run_attack_version_id_attack_version"):
        session.execute(delete(AttackVersion).where(AttackVersion.id == version.id))


def test_deleting_a_report_removes_its_links_but_not_reference_data(session: Session) -> None:
    version = make_version(session)
    technique = make_technique(session, version)
    apt29 = make_entity(session, EntityKind.ACTOR, "APT29")
    tool = make_entity(session, EntityKind.TOOL, "Mimikatz")
    procedure = Procedure(technique_attack_id="T1053", name="schtasks at logon")
    session.add(procedure)
    session.flush()

    def populate(filename: str) -> Report:
        report = make_report(session, filename)
        extraction = make_extraction(session, report)
        behavior = make_behavior(session, extraction)
        session.add(mapping(make_run(session, extraction, version), behavior, technique))
        actor_mention = make_mention(session, extraction, "Cozy Bear")
        tool_mention = make_mention(session, extraction, "mimikatz", EntityKind.TOOL)
        resolve(session, actor_mention, apt29)
        resolve(session, tool_mention, tool)
        session.add_all(
            [
                ReportEntity(report_id=report.id, entity_id=apt29.id, mention_id=actor_mention.id),
                ReportEntity(report_id=report.id, entity_id=tool.id, asserted_by_key_prefix="op_1"),
                tool_link(behavior, tool, mention_id=tool_mention.id),
                BehaviorProcedure(
                    behavior_id=behavior.id,
                    procedure_id=procedure.id,
                    asserted_by_key_prefix="op_1",
                ),
            ]
        )
        report.active_extraction_id = extraction.id
        session.flush()
        return report

    populate("keep.pdf")
    report = populate("a.pdf")

    session.delete(report)
    check_deferred_constraints(session)

    assert count(session, Report) == 1
    assert count(session, MappingRun) == 1
    assert count(session, BehaviorTechnique) == 1
    assert count(session, EntityMention) == 2
    assert count(session, ReportEntity) == 2
    assert count(session, BehaviorTool) == 1
    assert count(session, BehaviorProcedure) == 1
    assert count(session, Entity) == 2
    assert count(session, Technique) == 1
    assert count(session, Procedure) == 1
