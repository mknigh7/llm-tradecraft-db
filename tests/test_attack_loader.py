import http.client
import json
from pathlib import Path

import pytest
from attack_bundle import BundleBuilder, sample_bundle
from helpers import count, make_entity, make_extraction, make_report
from sqlalchemy import select
from sqlalchemy.orm import Session

from llm_tradecraft_db import cli
from llm_tradecraft_db.attack.bundle import parse_bundle
from llm_tradecraft_db.attack.loader import (
    AttackImportError,
    import_release,
    seed_entities,
    set_current,
)
from llm_tradecraft_db.db.enums import AliasSource, EntityKind, EntitySource
from llm_tradecraft_db.db.models import (
    AttackVersion,
    Entity,
    EntityAlias,
    EntityMention,
    RejectedName,
    Technique,
)
from llm_tradecraft_db.names import rejected, settle


def load(session: Session, version: str = "16.1", **options: object):
    return import_release(session, parse_bundle(sample_bundle(version).build()), **options)


def aliases(session: Session, entity: Entity) -> dict[str, str]:
    rows = session.scalars(select(EntityAlias).where(EntityAlias.entity_id == entity.id))
    return {row.alias: row.source for row in rows}


def entity_named(session: Session, name: str) -> Entity:
    return session.scalars(select(Entity).where(Entity.name == name)).one()


def test_import_stores_techniques_with_their_links(session: Session) -> None:
    result = load(session)
    assert (result.version, result.techniques, result.is_current) == ("16.1", 5, True)

    version = session.scalars(select(AttackVersion)).one()
    assert (version.version, str(version.released_on), version.is_current) == (
        "16.1",
        "2024-11-12",
        True,
    )
    rows = {t.attack_id: t for t in session.scalars(select(Technique))}
    assert {t.attack_version_id for t in rows.values()} == {version.id}
    task = rows["T1053"]
    assert (task.tactics, task.platforms) == (["execution", "persistence"], ["Windows", "Linux"])
    assert task.detection == "Monitor scheduled task creation."
    assert rows["T1053.005"].parent_id == task.id
    assert rows["T1053.004"].parent_id == task.id
    assert rows["T1053.004"].revoked_by_id == rows["T1053.005"].id
    assert rows["T1168"].revoked_by_id == task.id
    assert rows["T1064"].deprecated


def test_a_release_is_imported_once(session: Session) -> None:
    load(session)
    with pytest.raises(AttackImportError, match="ATT&CK 16.1 is already imported"):
        load(session)
    assert count(session, AttackVersion) == 1


def test_only_the_first_release_becomes_current_by_default(session: Session) -> None:
    assert load(session, "16.1").is_current
    assert not load(session, "17.0").is_current
    assert load(session, "18.0", make_current=True).is_current
    current = session.scalars(select(AttackVersion.version).where(AttackVersion.is_current)).all()
    assert current == ["18.0"]
    assert count(session, Technique) == 15

    assert set_current(session, "16.1").is_current
    current = session.scalars(select(AttackVersion.version).where(AttackVersion.is_current)).all()
    assert current == ["16.1"]
    with pytest.raises(AttackImportError, match="ATT&CK 9.0 is not imported"):
        set_current(session, "9.0")


def test_first_release_can_be_left_not_current(session: Session) -> None:
    assert not load(session, make_current=False).is_current


def test_import_seeds_entities_and_aliases(session: Session) -> None:
    result = load(session)
    assert (result.seed.created, result.seed.updated, result.seed.aliases_added) == (6, 0, 12)

    apt29 = entity_named(session, "APT29")
    assert (apt29.kind, apt29.attack_id, apt29.description) == (
        EntityKind.ACTOR,
        "G0016",
        "A threat group.",
    )
    assert aliases(session, apt29) == dict.fromkeys(
        ["APT29", "Cozy Bear", "Dark Halo", "Midnight Blizzard", "UNC2452"], AliasSource.ATTACK
    )
    ngrok = entity_named(session, "ngrok")
    assert (ngrok.kind, ngrok.tool_kind) == (EntityKind.TOOL, None)
    assert set(aliases(session, ngrok)) == {"ngrok", "ngrok tunnel"}
    assert entity_named(session, "Cobalt Strike").kind == EntityKind.MALWARE
    # Shared within the release, so it resolves to neither group.
    assert not session.scalars(select(EntityAlias).where(EntityAlias.alias == "UAC-0056")).all()
    assert any("UAC-0056" in warning for warning in result.warnings)


def test_seeding_again_changes_nothing(session: Session) -> None:
    release = parse_bundle(sample_bundle().build())
    import_release(session, release)
    again = seed_entities(session, release.entities)
    assert (again.created, again.updated, again.aliases_added, again.warnings) == (0, 0, 0, [])


def test_an_older_release_does_not_seed_entities(session: Session) -> None:
    load(session, "17.0")
    builder = BundleBuilder("16.1")
    builder.technique("T1053")
    builder.group("G0099", "Old Group")
    result = import_release(session, parse_bundle(builder.build()))

    assert result.seed is None
    assert result.warnings == ["entities not seeded: ATT&CK 17.0 is newer and already imported"]
    assert not session.scalars(select(Entity).where(Entity.name == "Old Group")).all()
    assert count(session, AttackVersion) == 2


def test_a_newer_release_renames_and_extends_entities(session: Session) -> None:
    load(session, "16.1")
    builder = BundleBuilder("17.0")
    builder.technique("T1053")
    builder.group("G0016", "Midnight Blizzard", ("APT29", "NOBELIUM"), description="Renamed.")
    builder.group("G0200", "New Group")
    result = import_release(session, parse_bundle(builder.build()))

    assert (result.seed.created, result.seed.updated, result.seed.aliases_added) == (1, 1, 2)
    renamed = session.scalars(select(Entity).where(Entity.attack_id == "G0016")).one()
    assert (renamed.name, renamed.description) == ("Midnight Blizzard", "Renamed.")
    # Names from the earlier release are kept.
    assert set(aliases(session, renamed)) == {
        "APT29",
        "Cozy Bear",
        "Dark Halo",
        "Midnight Blizzard",
        "NOBELIUM",
        "UNC2452",
    }
    # Entities the newer release no longer lists are left in place.
    assert entity_named(session, "Thrip").attack_id == "G0076"


def test_operator_entities_are_adopted_and_operator_aliases_win(session: Session) -> None:
    mine = make_entity(session, EntityKind.ACTOR, "apt29", description="Ours.")
    other = make_entity(session, EntityKind.ACTOR, "Local Cluster")
    other.aliases.append(EntityAlias(alias="Cozy Bear", source=AliasSource.OPERATOR))
    something = make_entity(session, EntityKind.ACTOR, "Something")
    something.aliases.append(EntityAlias(alias="Thrip", source=AliasSource.OPERATOR))
    # The same name under another kind is a different entity.
    make_entity(session, EntityKind.MALWARE, "ngrok")
    session.flush()

    result = load(session)
    assert (result.seed.created, result.seed.updated) == (4, 1)
    assert (mine.attack_id, mine.name, mine.description) == ("G0016", "apt29", "Ours.")
    assert aliases(session, mine) == {
        "apt29": AliasSource.OPERATOR,
        "Dark Halo": AliasSource.ATTACK,
        "Midnight Blizzard": AliasSource.ATTACK,
        "UNC2452": AliasSource.ATTACK,
    }
    assert "Cozy Bear" in aliases(session, other)
    assert not session.scalars(select(Entity).where(Entity.attack_id == "G0076")).all()
    assert entity_named(session, "Cobalt Strike").attack_id == "S0154"
    kinds = session.scalars(select(Entity.kind).where(Entity.name == "ngrok")).all()
    assert sorted(kinds) == [EntityKind.MALWARE, EntityKind.TOOL]
    assert "alias 'Cozy Bear' of G0016 APT29 belongs to Local Cluster; not added" in result.warnings
    assert "skipped G0076 Thrip: the name is an alias of Something" in result.warnings


def test_a_rename_onto_a_taken_name_is_refused(session: Session) -> None:
    load(session, "16.1")
    builder = BundleBuilder("17.0")
    builder.technique("T1053")
    builder.group("G0016", "Thrip")
    result = import_release(session, parse_bundle(builder.build()))

    assert session.scalars(select(Entity.name).where(Entity.attack_id == "G0016")).one() == "APT29"
    assert result.warnings == ["G0016 keeps the name APT29: Thrip belongs to another actor"]


def test_an_attack_id_does_not_change_kind(session: Session) -> None:
    load(session, "16.1")
    builder = BundleBuilder("17.0")
    builder.technique("T1053")
    builder.software("tool", "S0154", "Cobalt Strike", ("CS",))
    before = (count(session, Entity), count(session, EntityAlias))
    result = import_release(session, parse_bundle(builder.build()))

    assert result.warnings == ["skipped S0154 Cobalt Strike: already stored as a malware"]
    assert (result.seed.created, result.seed.updated, result.seed.aliases_added) == (0, 0, 0)
    assert (count(session, Entity), count(session, EntityAlias)) == before
    stored = session.scalars(select(Entity).where(Entity.attack_id == "S0154")).one()
    assert stored.kind == EntityKind.MALWARE
    assert set(aliases(session, stored)) == {"Cobalt Strike", "Beacon"}


def next_release(version: str = "17.0") -> BundleBuilder:
    builder = BundleBuilder(version)
    builder.technique("T1053")
    return builder


def test_later_releases_do_not_overwrite_an_adopted_operator_entity(session: Session) -> None:
    mine = make_entity(session, EntityKind.ACTOR, "apt29", description="Ours.")
    blank = make_entity(session, EntityKind.ACTOR, "thrip")
    load(session, "16.1")

    builder = next_release()
    builder.group("G0016", "Midnight Blizzard", ("NOBELIUM",), description="Renamed.")
    builder.group("G0076", "Thrip", description="From ATT&CK.")
    result = import_release(session, parse_bundle(builder.build()))

    assert (mine.name, mine.description) == ("apt29", "Ours.")
    # ATT&CK's new name still resolves to it, as an alias.
    assert {"apt29", "Midnight Blizzard", "NOBELIUM"} <= set(aliases(session, mine))
    assert aliases(session, mine)["apt29"] == AliasSource.OPERATOR
    # Only a description the operator left empty is filled in.
    assert (blank.name, blank.description) == ("thrip", "From ATT&CK.")
    assert result.warnings == []


def test_an_alias_is_not_added_over_an_entity_name_without_an_alias_row(session: Session) -> None:
    # The schema allows an entity whose own name has no alias row.
    bare = Entity(kind=EntityKind.ACTOR, name="Cozy Bear")
    session.add(bare)
    session.flush()
    result = load(session)

    apt29 = entity_named(session, "APT29")
    assert "Cozy Bear" not in aliases(session, apt29)
    assert aliases(session, bare) == {}
    assert "alias 'Cozy Bear' of G0016 APT29 belongs to Cozy Bear; not added" in result.warnings


def test_an_entity_missing_its_own_name_alias_gets_one(session: Session) -> None:
    load(session, "16.1")
    apt29 = entity_named(session, "APT29")
    session.delete(session.scalars(select(EntityAlias).where(EntityAlias.alias == "APT29")).one())
    session.flush()
    release = parse_bundle(sample_bundle("17.0").build())
    result = import_release(session, release)
    assert "APT29" in aliases(session, apt29)
    assert result.seed.aliases_added == 1


def test_a_seeded_alias_that_becomes_ambiguous_is_removed(session: Session) -> None:
    builder = next_release("16.1")
    builder.group("G0001", "Alpha", ("Signal", "Steady"))
    import_release(session, parse_bundle(builder.build()))
    alpha = entity_named(session, "Alpha")
    assert set(aliases(session, alpha)) == {"Alpha", "Signal", "Steady"}

    builder = next_release()
    builder.group("G0001", "Alpha", ("Signal", "Steady"))
    builder.group("G0002", "Beta", ("signal",))
    result = import_release(session, parse_bundle(builder.build()))

    assert set(aliases(session, alpha)) == {"Alpha", "Steady"}
    assert set(aliases(session, entity_named(session, "Beta"))) == {"Beta"}
    assert result.seed.aliases_removed == 1
    assert "alias 'Signal' removed from Alpha: more than one entity now uses it" in result.warnings


def test_an_operator_alias_that_attack_makes_ambiguous_is_kept(session: Session) -> None:
    mine = make_entity(session, EntityKind.ACTOR, "Local Cluster")
    mine.aliases.append(EntityAlias(alias="Signal", source=AliasSource.OPERATOR))
    session.flush()
    builder = next_release()
    builder.group("G0001", "Alpha", ("Signal",))
    builder.group("G0002", "Beta", ("Signal",))
    result = import_release(session, parse_bundle(builder.build()))

    assert "Signal" in aliases(session, mine)
    assert result.seed.aliases_removed == 0


def test_a_seeded_alias_gives_way_to_a_new_entity_of_that_name(session: Session) -> None:
    builder = next_release("16.1")
    builder.group("G0030", "Lotus Blossom", ("Thrip",))
    import_release(session, parse_bundle(builder.build()))

    builder = next_release()
    builder.group("G0030", "Lotus Blossom", ("Thrip",))
    builder.group("G0076", "Thrip")
    result = import_release(session, parse_bundle(builder.build()))

    assert set(aliases(session, entity_named(session, "Lotus Blossom"))) == {"Lotus Blossom"}
    thrip = entity_named(session, "Thrip")
    assert (thrip.attack_id, set(aliases(session, thrip))) == ("G0076", {"Thrip"})
    assert result.seed.aliases_removed == 1
    assert "alias 'Thrip' removed from Lotus Blossom: it is now the name of G0076" in (
        result.warnings
    )


def test_a_rename_that_changes_only_capitalization(session: Session) -> None:
    builder = next_release("16.1")
    builder.software("tool", "S0508", "Ngrok")
    import_release(session, parse_bundle(builder.build()))
    builder = next_release()
    builder.software("tool", "S0508", "ngrok", description="Tunnel.")
    import_release(session, parse_bundle(builder.build()))
    builder = next_release("18.0")
    builder.software("tool", "S0508", "ngrok", description="Tunnel, again.")
    import_release(session, parse_bundle(builder.build()))

    tool = session.scalars(select(Entity).where(Entity.attack_id == "S0508")).one()
    assert (tool.name, tool.description) == ("ngrok", "Tunnel, again.")
    assert aliases(session, tool) == {"ngrok": AliasSource.ATTACK}


def test_seeded_entities_are_marked_as_maintained_by_attack(session: Session) -> None:
    mine = make_entity(session, EntityKind.ACTOR, "apt29")
    load(session)
    assert mine.source == EntitySource.OPERATOR
    assert entity_named(session, "Thrip").source == EntitySource.ATTACK


def test_an_adopted_entity_without_its_own_alias_row_stays_the_operators(
    session: Session,
) -> None:
    bare = Entity(kind=EntityKind.ACTOR, name="Alpha", description="Ours.")
    session.add(bare)
    session.flush()
    builder = next_release("16.1")
    builder.group("G0001", "Alpha", description="From ATT&CK.")
    import_release(session, parse_bundle(builder.build()))
    assert aliases(session, bare) == {"Alpha": AliasSource.OPERATOR}

    builder = next_release()
    builder.group("G0001", "Beta", description="Renamed.")
    import_release(session, parse_bundle(builder.build()))
    assert (bare.name, bare.description, bare.attack_id) == ("Alpha", "Ours.", "G0001")
    assert aliases(session, bare) == {"Alpha": AliasSource.OPERATOR, "Beta": AliasSource.ATTACK}


def test_an_entity_a_model_made_is_adopted_and_stays_ours(session: Session) -> None:
    made = Entity(kind=EntityKind.ACTOR, name="apt29", source=EntitySource.MODEL)
    made.aliases.append(EntityAlias(alias="apt29", source=AliasSource.MODEL))
    # One without the alias row for its own name.
    bare = Entity(kind=EntityKind.ACTOR, name="thrip", source=EntitySource.MODEL)
    session.add_all([made, bare])
    session.flush()

    result = load(session, "16.1")
    assert (made.attack_id, made.name, made.source) == ("G0016", "apt29", EntitySource.MODEL)
    assert aliases(session, made) == {
        "apt29": AliasSource.MODEL,
        "Cozy Bear": AliasSource.ATTACK,
        "Dark Halo": AliasSource.ATTACK,
        "Midnight Blizzard": AliasSource.ATTACK,
        "UNC2452": AliasSource.ATTACK,
    }
    # The missing row is written as the entity's own, not as ATT&CK's.
    assert (bare.attack_id, aliases(session, bare)) == ("G0076", {"thrip": AliasSource.MODEL})
    # Adopted, not made beside: the two that were here are updated, and
    # no group of the release is made a second time.
    assert (result.seed.created, result.seed.updated) == (4, 2)
    assert count(session, Entity) == 6

    # A later release renames both and describes them. They keep their
    # names and descriptions, as an operator's entity does, and take only
    # the new names.
    builder = next_release()
    builder.group("G0016", "Midnight Blizzard", ("NOBELIUM",), description="Renamed.")
    builder.group("G0076", "Thrip Team", description="From ATT&CK.")
    result = import_release(session, parse_bundle(builder.build()))
    # The description was empty and the first import filled it; it is ours since.
    assert (made.name, made.source) == ("apt29", EntitySource.MODEL)
    assert made.description and made.description != "Renamed."
    assert {"apt29", "Midnight Blizzard", "NOBELIUM"} <= set(aliases(session, made))
    assert aliases(session, made)["apt29"] == AliasSource.MODEL
    assert (bare.name, bare.source) == ("thrip", EntitySource.MODEL)
    assert aliases(session, bare) == {"thrip": AliasSource.MODEL, "Thrip Team": AliasSource.ATTACK}
    assert result.warnings == []


def test_an_import_leaves_the_list_of_names_and_its_alias_wins(session: Session) -> None:
    """An operator said a name is never an actor, and a release then lists
    it as an alias. The entry stays, the import says nothing of it, and a
    report that writes the name is resolved to the entity (design 6.4)."""
    entry = RejectedName(kind=EntityKind.ACTOR, name="cozy bear", created_by="ltdb_abc")
    other = RejectedName(kind=EntityKind.TOOL, name="Cozy Bear", created_by="ltdb_abc")
    session.add_all([entry, other])
    report = make_report(session)
    extraction = make_extraction(session, report)
    actor = EntityMention(surface_text="COZY BEAR", entity_kind="actor", start_line=1, end_line=1)
    tool = EntityMention(surface_text="COZY BEAR", entity_kind="tool", start_line=1, end_line=1)
    extraction.mentions += [actor, tool]
    session.flush()

    load(session, "16.1")
    apt29 = entity_named(session, "APT29")
    assert session.scalars(select(RejectedName.id).order_by(RejectedName.id)).all() == [
        entry.id,
        other.id,
    ]
    assert {(row.id, held) for row, held, _ in rejected.listed(session)} == {
        (entry.id, apt29.id),
        (other.id, None),
    }
    settled = settle.settle(session, [actor, tool])
    assert (settled.resolved, settled.rejected, settled.waiting) == ([actor], [tool], [])
    assert (actor.status, actor.entity_id) == ("resolved", apt29.id)
    assert (tool.status, tool.entity_id) == ("rejected", None)


def test_an_attack_entity_is_updated_whatever_its_alias_rows_say(session: Session) -> None:
    builder = next_release("16.1")
    builder.group("G0001", "Alpha", description="One.")
    import_release(session, parse_bundle(builder.build()))
    alpha = entity_named(session, "Alpha")
    # Its own-name alias is lost, and an operator adds the name it will get next.
    session.delete(session.scalars(select(EntityAlias).where(EntityAlias.alias == "Alpha")).one())
    session.add(
        EntityAlias(entity_id=alpha.id, kind=alpha.kind, alias="BETA", source=AliasSource.OPERATOR)
    )
    session.flush()

    builder = next_release()
    builder.group("G0001", "Beta", description="Two.")
    import_release(session, parse_bundle(builder.build()))
    assert (alpha.name, alpha.description) == ("Beta", "Two.")
    # The operator's spelling of the alias is not rewritten.
    assert aliases(session, alpha) == {"BETA": AliasSource.OPERATOR, "Alpha": AliasSource.ATTACK}

    builder = next_release("18.0")
    builder.group("G0001", "Gamma", description="Three.")
    import_release(session, parse_bundle(builder.build()))
    assert (alpha.name, alpha.description) == ("Gamma", "Three.")
    assert set(aliases(session, alpha)) == {"Alpha", "BETA", "Gamma"}


def test_a_former_name_that_becomes_ambiguous_is_removed_at_once(session: Session) -> None:
    builder = next_release("16.1")
    builder.group("G0001", "Signal")
    import_release(session, parse_bundle(builder.build()))

    builder = next_release()
    builder.group("G0001", "Alpha", ("Signal",))
    builder.group("G0002", "Beta", ("Signal",))
    result = import_release(session, parse_bundle(builder.build()))

    alpha = session.scalars(select(Entity).where(Entity.attack_id == "G0001")).one()
    assert alpha.name == "Alpha"
    assert set(aliases(session, alpha)) == {"Alpha"}
    assert result.seed.aliases_removed == 1
    assert not session.scalars(select(EntityAlias).where(EntityAlias.alias == "Signal")).all()


@pytest.mark.parametrize(("renamed", "arriving"), [("G0002", "G0001"), ("G0001", "G0002")])
def test_a_name_passes_from_a_renamed_entity_to_a_new_one(
    session: Session, renamed: str, arriving: str
) -> None:
    builder = next_release("16.1")
    builder.group(renamed, "Alpha")
    import_release(session, parse_bundle(builder.build()))

    builder = next_release()
    builder.group(renamed, "Beta")
    builder.group(arriving, "Alpha")
    result = import_release(session, parse_bundle(builder.build()))

    names = dict(session.execute(select(Entity.attack_id, Entity.name)).all())
    assert names == {renamed: "Beta", arriving: "Alpha"}
    assert set(aliases(session, entity_named(session, "Beta"))) == {"Beta"}
    assert set(aliases(session, entity_named(session, "Alpha"))) == {"Alpha"}
    assert result.warnings == [f"alias 'Alpha' removed from Beta: it is now the name of {arriving}"]


def drop_alias(session: Session, alias: str) -> None:
    session.delete(session.scalars(select(EntityAlias).where(EntityAlias.alias == alias)).one())
    session.flush()


@pytest.mark.parametrize(("renamed", "arriving"), [("G0002", "G0001"), ("G0001", "G0002")])
def test_a_name_passes_on_when_its_alias_row_was_missing(
    session: Session, renamed: str, arriving: str
) -> None:
    builder = next_release("16.1")
    builder.group(renamed, "Alpha")
    import_release(session, parse_bundle(builder.build()))
    drop_alias(session, "Alpha")

    builder = next_release()
    builder.group(renamed, "Beta")
    builder.group(arriving, "Alpha")
    import_release(session, parse_bundle(builder.build()))

    names = dict(session.execute(select(Entity.attack_id, Entity.name)).all())
    assert names == {renamed: "Beta", arriving: "Alpha"}
    assert set(aliases(session, entity_named(session, "Beta"))) == {"Beta"}
    assert set(aliases(session, entity_named(session, "Alpha"))) == {"Alpha"}


def test_a_former_name_with_no_alias_row_is_not_kept_when_ambiguous(session: Session) -> None:
    builder = next_release("16.1")
    builder.group("G0001", "Gamma")
    builder.group("G0002", "Alpha")
    import_release(session, parse_bundle(builder.build()))
    drop_alias(session, "Alpha")

    builder = next_release()
    builder.group("G0001", "Gamma", ("Alpha",))
    builder.group("G0002", "Beta", ("Alpha",))
    result = import_release(session, parse_bundle(builder.build()))

    assert set(aliases(session, entity_named(session, "Beta"))) == {"Beta"}
    assert set(aliases(session, entity_named(session, "Gamma"))) == {"Gamma"}
    assert (result.seed.aliases_added, result.seed.aliases_removed) == (1, 0)


def test_cli_imports_lists_and_selects(run_cli, tmp_path: Path) -> None:
    assert run_cli("attack", "list") == (0, "No ATT&CK release is imported.\n", "")

    for version in ("16.1", "9.0"):
        (tmp_path / f"{version}.json").write_text(json.dumps(sample_bundle(version).build()))
    code, out, err = run_cli("attack", "import", "--file", str(tmp_path / "16.1.json"))
    assert code == 0
    assert out == (
        "Imported ATT&CK 16.1: 5 techniques (current).\n"
        "Entities: 6 created, 0 updated, 12 aliases added, 0 removed.\n"
    )
    assert err.count("warning: ") == 3

    code, out, err = run_cli("attack", "import", "--file", str(tmp_path / "9.0.json"))
    assert (code, out) == (0, "Imported ATT&CK 9.0: 5 techniques (not current).\n")
    assert "entities not seeded" in err

    assert run_cli("attack", "set-current", "9.0") == (0, "ATT&CK 9.0 is now current.\n", "")
    assert run_cli("attack", "list")[1] == (
        "9.0  2024-11-12  5 techniques  (current)\n16.1  2024-11-12  5 techniques\n"
    )


def test_cli_reports_errors(run_cli, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = tmp_path / "bundle.json"
    path.write_text("not json")
    code, _, err = run_cli("attack", "import", "--file", str(path))
    assert code == 1
    assert err.startswith("error: bundle is not valid JSON")

    assert run_cli("attack", "import", "--file", str(tmp_path / "missing.json"))[0] == 1
    assert run_cli("attack", "set-current", "9.0") == (1, "", "error: ATT&CK 9.0 is not imported\n")

    monkeypatch.setattr(cli, "download_bundle", lambda version: sample_bundle("16.1").build())
    code, out, err = run_cli("attack", "import", "--release", "17.0")
    assert (code, out) == (1, "")
    assert err == "error: asked for ATT&CK 17.0 but received 16.1\n"
    assert run_cli("attack", "list")[1] == "No ATT&CK release is imported.\n"

    def cut_off(version: str):
        raise http.client.IncompleteRead(b"partial")

    monkeypatch.setattr(cli, "download_bundle", cut_off)
    code, _, err = run_cli("attack", "import", "--release", "17.0")
    assert (code, err.startswith("error: IncompleteRead")) == (1, True)
