from helpers import count, make_entity, make_technique, make_version, rejected
from sqlalchemy import delete, text
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import AliasSource, EntityKind, ToolKind
from llm_tradecraft_db.db.models import (
    Action,
    AttackVersion,
    Entity,
    EntityAlias,
    Procedure,
    ProcedureAction,
    Technique,
)


def test_technique_is_unique_per_attack_version(session: Session) -> None:
    v16 = make_version(session, "16.1")
    v17 = make_version(session, "17.0")
    make_technique(session, v16, "T1053")
    make_technique(session, v17, "T1053")

    with rejected(session, "uq_technique_attack_version_id_attack_id"):
        make_technique(session, v16, "T1053")
    with rejected(session, "uq_attack_version_version"):
        make_version(session, "16.1")


def test_technique_defaults(session: Session) -> None:
    technique = make_technique(session, make_version(session))
    session.refresh(technique)
    assert (technique.tactics, technique.platforms, technique.data_sources) == ([], [], [])
    assert (technique.deprecated, technique.revoked) == (False, False)


def test_attack_id_format_is_enforced(session: Session) -> None:
    version = make_version(session)
    for bad in ("T105", "t1053", "T1053.1", "TA0001", "G0016"):
        with rejected(session, "ck_technique_attack_id_format"):
            make_technique(session, version, bad)


def test_sub_technique_has_a_parent_in_the_same_version(session: Session) -> None:
    v16 = make_version(session, "16.1")
    v17 = make_version(session, "17.0")
    parent = make_technique(session, v16, "T1053")
    make_technique(session, v16, "T1053.005", parent_id=parent.id)

    with rejected(session, "ck_technique_parent_iff_sub"):
        make_technique(session, v16, "T1053.002")
    with rejected(session, "ck_technique_parent_iff_sub"):
        make_technique(session, v16, "T1059", parent_id=parent.id)
    with rejected(session, "fk_technique_parent"):
        make_technique(session, v17, "T1053.005", parent_id=parent.id)


def test_revoked_by_points_within_the_same_version(session: Session) -> None:
    v16 = make_version(session, "16.1")
    v17 = make_version(session, "17.0")
    replacement = make_technique(session, v16, "T1053")
    make_technique(session, v16, "T1168", revoked=True, revoked_by_id=replacement.id)

    with rejected(session, "ck_technique_revoked_by_implies_revoked"):
        make_technique(session, v16, "T1169", revoked_by_id=replacement.id)
    with rejected(session, "fk_technique_revoked_by"):
        make_technique(session, v17, "T1168", revoked=True, revoked_by_id=replacement.id)


def test_only_one_attack_version_is_current(session: Session) -> None:
    v16 = make_version(session, "16.1")
    v17 = make_version(session, "17.0")
    v16.is_current = True
    session.flush()

    with rejected(session, "uq_attack_version_current"):
        v17.is_current = True

    v16.is_current = False
    session.flush()
    v17.is_current = True
    session.flush()


def test_deleting_an_attack_version_removes_its_techniques(session: Session) -> None:
    v16 = make_version(session, "16.1")
    v17 = make_version(session, "17.0")
    parent = make_technique(session, v16, "T1053")
    make_technique(session, v16, "T1053.005", parent_id=parent.id)
    make_technique(session, v17, "T1053")

    session.execute(delete(AttackVersion).where(AttackVersion.id == v16.id))
    assert count(session, Technique) == 1


def test_entity_name_is_unique_per_kind_ignoring_case(session: Session) -> None:
    make_entity(session, EntityKind.ACTOR, "APT29")
    # The same name may be a tool and a malware family.
    make_entity(session, EntityKind.TOOL, "Cobalt Strike")
    make_entity(session, EntityKind.MALWARE, "Cobalt Strike")

    with rejected(session, "uq_entity_kind_name"):
        session.add(Entity(kind=EntityKind.ACTOR, name="apt29"))
    with rejected(session, "ck_entity_kind"):
        session.add(Entity(kind="campaign", name="SolarWinds"))


def test_tool_kind_only_applies_to_tools(session: Session) -> None:
    make_entity(session, EntityKind.TOOL, "Mimikatz", tool_kind=ToolKind.OPEN_SOURCE)

    with rejected(session, "ck_entity_tool_kind_only_for_tools"):
        session.add(Entity(kind=EntityKind.ACTOR, name="FIN7", tool_kind=ToolKind.CUSTOM))
    with rejected(session, "ck_entity_tool_kind"):
        session.add(Entity(kind=EntityKind.TOOL, name="PsExec", tool_kind="freeware"))


def test_alias_is_unique_per_kind_ignoring_case(session: Session) -> None:
    apt29 = make_entity(session, EntityKind.ACTOR, "APT29")
    apt28 = make_entity(session, EntityKind.ACTOR, "APT28")
    tool = make_entity(session, EntityKind.TOOL, "Cozy Bear")
    apt29.aliases.append(EntityAlias(alias="Cozy Bear", source=AliasSource.ATTACK))
    session.flush()
    assert {alias.kind for alias in apt29.aliases} == {"actor"}
    assert tool.aliases[0].kind == "tool"

    with rejected(session, "uq_entity_alias_kind_alias"):
        apt28.aliases.append(EntityAlias(alias="COZY BEAR", source=AliasSource.OPERATOR))
    # The canonical name is an alias too, so it cannot be claimed either.
    with rejected(session, "uq_entity_alias_kind_alias"):
        apt28.aliases.append(EntityAlias(alias="apt29", source=AliasSource.OPERATOR))


def test_alias_kind_must_match_its_entity(session: Session) -> None:
    apt29 = make_entity(session, EntityKind.ACTOR, "APT29")

    with rejected(session, "fk_entity_alias_entity"):
        session.add(
            EntityAlias(
                entity_id=apt29.id, kind=EntityKind.TOOL, alias="Nobelium", source="operator"
            )
        )
    with rejected(session, "ck_entity_alias_source"):
        apt29.aliases.append(EntityAlias(alias="Nobelium", source="vendor"))


def test_deleting_an_entity_removes_its_aliases(session: Session) -> None:
    apt29 = make_entity(session, EntityKind.ACTOR, "APT29")
    make_entity(session, EntityKind.ACTOR, "APT28")
    session.delete(apt29)
    session.flush()
    assert count(session, EntityAlias) == 1


def test_procedures_and_actions(session: Session) -> None:
    apc = Procedure(technique_attack_id="T1055.004", name="Queue APC injection", platform="Windows")
    action = Action(external_id="MSV-0042", name="Inject via QueueUserAPC")
    session.add_all([apc, action])
    session.flush()
    session.add(
        ProcedureAction(procedure_id=apc.id, action_id=action.id, asserted_by_key_prefix="op_1")
    )
    session.flush()

    with rejected(session, "uq_procedure_technique_name"):
        session.add(Procedure(technique_attack_id="T1055.004", name="queue apc injection"))
    with rejected(session, "ck_procedure_technique_attack_id_format"):
        session.add(Procedure(technique_attack_id="process injection", name="Thread hijacking"))
    with rejected(session, "uq_action_external_id"):
        session.add(Action(external_id="MSV-0042", name="Duplicate"))
    with rejected(session, "pk_procedure_action"):
        session.add(
            ProcedureAction(procedure_id=apc.id, action_id=action.id, asserted_by_key_prefix="op_2")
        )

    session.delete(apc)
    session.flush()
    assert count(session, ProcedureAction) == 0
    assert count(session, Action) == 1


def test_entity_source_defaults_to_operator_and_is_checked(session: Session) -> None:
    entity = make_entity(session, EntityKind.ACTOR, "APT29")
    session.refresh(entity)
    assert entity.source == "operator"
    with rejected(session, "ck_entity_source"):
        make_entity(session, EntityKind.ACTOR, "APT28", source="mitre")
    # The database default, for rows not written through the model.
    stored = session.scalar(
        text("INSERT INTO entity (kind, name) VALUES ('actor', 'APT30') RETURNING source")
    )
    assert stored == "operator"
