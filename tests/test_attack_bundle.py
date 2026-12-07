from datetime import date

import pytest
from attack_bundle import BundleBuilder, sample_bundle

from llm_tradecraft_db.attack.bundle import BundleError, parse_bundle, version_key
from llm_tradecraft_db.attack.source import bundle_url
from llm_tradecraft_db.db.enums import EntityKind


def test_release_identity_comes_from_the_collection() -> None:
    release = parse_bundle(sample_bundle("16.1").build())
    assert (release.version, release.released_on) == ("16.1", date(2024, 11, 12))


def test_technique_fields() -> None:
    techniques = {t.attack_id: t for t in parse_bundle(sample_bundle().build()).techniques}
    assert list(techniques) == ["T1053", "T1053.004", "T1053.005", "T1064", "T1168"]

    task = techniques["T1053"]
    assert task.name == "Scheduled Task/Job"
    assert task.stix_id.startswith("attack-pattern--")
    assert task.description == "Adversaries may abuse task scheduling."
    assert task.tactics == ("execution", "persistence")
    assert task.platforms == ("Windows", "Linux")
    assert task.data_sources == ("Process: Process Creation",)
    assert task.detection == "Monitor scheduled task creation."
    assert task.url == "https://attack.mitre.org/techniques/T1053"
    assert (task.parent_attack_id, task.revoked, task.deprecated) == (None, False, False)

    # Releases from ATT&CK 18 on carry no detection text or data sources.
    sub = techniques["T1053.005"]
    assert (sub.parent_attack_id, sub.detection, sub.data_sources) == ("T1053", None, ())
    assert techniques["T1064"].deprecated


def test_revoked_techniques_point_at_their_replacement() -> None:
    techniques = {t.attack_id: t for t in parse_bundle(sample_bundle().build()).techniques}
    # A deprecated duplicate of the link is ignored.
    assert techniques["T1168"].revoked
    assert techniques["T1168"].revoked_by_attack_id == "T1053"
    # No sub-technique link survives revocation; the parent comes from the ID.
    assert techniques["T1053.004"].parent_attack_id == "T1053"
    assert techniques["T1053.004"].revoked_by_attack_id == "T1053.005"


def test_revoked_without_a_technique_replacement_is_reported() -> None:
    builder = BundleBuilder()
    builder.technique("T1001", revoked=True)
    gone = builder.technique("T1002", revoked=True)
    builder.link("revoked-by", gone, builder.group("G0001", "Group"))
    live = builder.technique("T1003")
    builder.link("revoked-by", live, gone)

    release = parse_bundle(builder.build())
    assert [t.revoked_by_attack_id for t in release.techniques] == [None, None, None]
    assert release.warnings == (
        "T1001 is revoked but names no replacement",
        "T1002 is replaced by intrusion-set, not a technique; link ignored",
        "T1003 has a replacement but is not revoked; link ignored",
    )


def test_sub_technique_parent_must_match_the_id_prefix() -> None:
    builder = BundleBuilder()
    builder.technique("T1053")
    other = builder.technique("T1059")
    builder.link("subtechnique-of", builder.technique("T1053.005"), other)
    with pytest.raises(BundleError, match=r"T1053\.005 is linked as a sub-technique of T1059"):
        parse_bundle(builder.build())

    builder = BundleBuilder()
    builder.technique("T1053.005")
    with pytest.raises(BundleError, match=r"no parent technique T1053"):
        parse_bundle(builder.build())

    builder = BundleBuilder()
    builder.link("subtechnique-of", builder.technique("T1059"), builder.technique("T1053"))
    with pytest.raises(BundleError, match="T1059 is linked as a sub-technique of T1053"):
        parse_bundle(builder.build())


def test_conflicting_links_are_rejected() -> None:
    builder = BundleBuilder()
    old = builder.technique("T1001", revoked=True)
    builder.link("revoked-by", old, builder.technique("T1002"))
    builder.link("revoked-by", old, builder.technique("T1003"))
    with pytest.raises(BundleError, match="T1001 has 2 revoked-by targets"):
        parse_bundle(builder.build())


def test_unusable_bundles_are_rejected() -> None:
    with pytest.raises(BundleError, match="not a STIX bundle"):
        parse_bundle({"objects": "none"})
    with pytest.raises(BundleError, match="exactly one x-mitre-collection"):
        parse_bundle({"objects": []})
    with pytest.raises(BundleError, match="not an Enterprise ATT&CK bundle"):
        parse_bundle(BundleBuilder(collection_id="x-mitre-collection--ics").build())
    with pytest.raises(BundleError, match="unusable release version"):
        parse_bundle(BundleBuilder(version="latest").build())
    with pytest.raises(BundleError, match="unusable release version"):
        parse_bundle(BundleBuilder(version="1." + "9" * 5000).build())

    builder = BundleBuilder()
    builder.technique("TA0001")
    with pytest.raises(BundleError, match="unusable ATT&CK ID 'TA0001'"):
        parse_bundle(builder.build())

    builder = BundleBuilder()
    builder.technique("T1053")
    builder.technique("T1053")
    with pytest.raises(BundleError, match="more than one technique: T1053"):
        parse_bundle(builder.build())


def test_entities_come_from_active_groups_and_software() -> None:
    release = parse_bundle(sample_bundle().build())
    entities = {(e.kind, e.name): e for e in release.entities}
    assert sorted(entities) == [
        (EntityKind.ACTOR, "APT29"),
        (EntityKind.ACTOR, "Ember Bear"),
        (EntityKind.ACTOR, "Saint Bear"),
        (EntityKind.ACTOR, "Thrip"),
        (EntityKind.MALWARE, "Cobalt Strike"),
        (EntityKind.TOOL, "ngrok"),
    ]
    apt29 = entities[EntityKind.ACTOR, "APT29"]
    assert (apt29.attack_id, apt29.description) == ("G0016", "A threat group.")
    assert entities[EntityKind.MALWARE, "Cobalt Strike"].aliases == ("Beacon",)


def test_revoked_entities_pass_their_names_to_the_replacement() -> None:
    entities = {e.name: e for e in parse_bundle(sample_bundle().build()).entities}
    assert entities["APT29"].aliases == (
        "Cozy Bear",
        "Dark Halo",
        "Midnight Blizzard",
        "UNC2452",
    )
    # Across kinds too, and a name that differs only by case is not repeated.
    assert entities["ngrok"].aliases == ("ngrok tunnel",)


def test_ambiguous_aliases_are_given_to_no_entity() -> None:
    release = parse_bundle(sample_bundle().build())
    entities = {e.name: e for e in release.entities}
    assert entities["Ember Bear"].aliases == ()
    assert entities["Saint Bear"].aliases == ()
    assert set(release.warnings) == {
        "alias 'UAC-0056' is shared by Ember Bear, Saint Bear; not added to Ember Bear",
        "alias 'UAC-0056' is shared by Ember Bear, Saint Bear; not added to Saint Bear",
        "alias 'Thrip' of Saint Bear is the name of Thrip; not added",
    }


def test_duplicate_entities_are_skipped() -> None:
    builder = BundleBuilder()
    builder.group("G0001", "First")
    builder.group("G0001", "Second")
    builder.group("G0002", "first")
    builder.group("X1", "Bad ID")
    release = parse_bundle(builder.build())
    assert [e.name for e in release.entities] == ["First"]
    assert len(release.warnings) == 3


def test_versions_sort_numerically() -> None:
    assert sorted(["16.1", "9.0", "16.0", "20.1"], key=version_key) == [
        "9.0",
        "16.0",
        "16.1",
        "20.1",
    ]


def test_download_url_is_built_only_from_a_version_number() -> None:
    assert bundle_url("16.1").endswith("/enterprise-attack/enterprise-attack-16.1.json")
    for bad in ("latest", "16.1/../../x", "16", ""):
        with pytest.raises(BundleError):
            bundle_url(bad)


def test_a_stix_id_is_used_once() -> None:
    builder = BundleBuilder()
    first = builder.technique("T1001")
    builder.technique("T1002")
    builder.objects[-1]["id"] = first
    with pytest.raises(BundleError, match="STIX ID used by more than one object"):
        parse_bundle(builder.build())


def damaged(change) -> dict:
    builder = sample_bundle()
    change(builder.objects)
    return builder.build()


def of_type(objects: list[dict], stix_type: str) -> dict:
    return next(obj for obj in objects if obj["type"] == stix_type)


@pytest.mark.parametrize(
    "change",
    [
        lambda objects: objects[1].update(id=[]),
        lambda objects: objects[1].pop("type"),
        lambda objects: of_type(objects, "relationship").pop("source_ref"),
        lambda objects: of_type(objects, "relationship").update(target_ref=7),
        lambda objects: of_type(objects, "attack-pattern").update(external_references=["x"]),
        lambda objects: of_type(objects, "attack-pattern").update(external_references="x"),
        lambda objects: of_type(objects, "attack-pattern").update(x_mitre_platforms="Linux"),
        lambda objects: of_type(objects, "attack-pattern").update(kill_chain_phases={"a": 1}),
        lambda objects: of_type(objects, "attack-pattern").update(description=["text"]),
        lambda objects: of_type(objects, "attack-pattern").pop("name"),
        lambda objects: of_type(objects, "intrusion-set").update(name=7),
        lambda objects: of_type(objects, "intrusion-set").update(aliases="Bear"),
        lambda objects: of_type(objects, "malware").update(x_mitre_aliases="Beacon"),
        lambda objects: of_type(objects, "x-mitre-collection").update(x_mitre_version=16.1),
    ],
)
def test_malformed_objects_are_rejected_as_bundle_errors(change) -> None:
    with pytest.raises(BundleError):
        parse_bundle(damaged(change))


def test_stray_values_in_lists_are_ignored() -> None:
    def change(objects: list[dict]) -> None:
        objects.append("not an object")
        task = of_type(objects, "attack-pattern")
        task["x_mitre_platforms"] = ["Windows", 7, " "]
        task["kill_chain_phases"].append("stray")
        of_type(objects, "intrusion-set")["aliases"].append(7)

    release = parse_bundle(damaged(change))
    assert release.techniques[0].platforms == ("Windows",)
    assert release.techniques[0].tactics == ("execution", "persistence")


def test_ambiguous_aliases_are_reported_for_the_loader() -> None:
    release = parse_bundle(sample_bundle().build())
    assert release.ambiguous_aliases == {(EntityKind.ACTOR, "uac-0056")}
