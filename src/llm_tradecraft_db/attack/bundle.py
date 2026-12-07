"""Read an Enterprise ATT&CK STIX bundle into plain records (design 6.3, 6.4).

Nothing here touches the database. `parse_bundle` checks the bundle and
returns what the loader stores: techniques for one release, and the groups
and software that seed the entity and alias tables.
"""

import re
from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from llm_tradecraft_db.db.enums import EntityKind

# The collection object that identifies an Enterprise ATT&CK bundle. ICS and
# Mobile are separate matrices and are not loaded.
ENTERPRISE_COLLECTION_ID = "x-mitre-collection--1f5f1533-f617-4ca8-9ab4-6a02367fa019"

VERSION_PATTERN = re.compile(r"^[0-9]{1,4}\.[0-9]{1,4}$")
TECHNIQUE_ID_PATTERN = re.compile(r"^T[0-9]{4}(\.[0-9]{3})?$")
ENTITY_ID_PATTERN = re.compile(r"^[GS][0-9]{4}$")

ENTITY_KINDS = {
    "intrusion-set": EntityKind.ACTOR,
    "malware": EntityKind.MALWARE,
    "tool": EntityKind.TOOL,
}
NAMED_TYPES = {"attack-pattern", *ENTITY_KINDS}
# Groups list other names under `aliases`, software under `x_mitre_aliases`.
ALIAS_FIELDS = {
    "intrusion-set": "aliases",
    "malware": "x_mitre_aliases",
    "tool": "x_mitre_aliases",
}


class BundleError(ValueError):
    """The bundle is not a usable Enterprise ATT&CK release."""


@dataclass(frozen=True)
class TechniqueRecord:
    attack_id: str
    stix_id: str
    name: str
    description: str | None
    tactics: tuple[str, ...]
    platforms: tuple[str, ...]
    data_sources: tuple[str, ...]
    detection: str | None
    url: str | None
    deprecated: bool
    revoked: bool
    parent_attack_id: str | None
    revoked_by_attack_id: str | None


@dataclass(frozen=True)
class EntityRecord:
    kind: EntityKind
    attack_id: str
    name: str
    description: str | None
    # Other names, without the canonical name. Unambiguous within the bundle.
    aliases: tuple[str, ...]


@dataclass(frozen=True)
class Release:
    version: str
    released_on: date | None
    techniques: tuple[TechniqueRecord, ...]
    entities: tuple[EntityRecord, ...]
    warnings: tuple[str, ...] = field(default=())
    # Lower-cased aliases that two entities of one kind both claim.
    ambiguous_aliases: frozenset[tuple[EntityKind, str]] = field(default=frozenset())


def version_key(version: str) -> tuple[int, ...]:
    """Sort key for release versions, so that 9.0 sorts before 16.1."""
    return tuple(int(part) for part in version.split("."))


def parse_bundle(bundle: Any) -> Release:
    if not isinstance(bundle, dict) or not isinstance(bundle.get("objects"), list):
        raise BundleError("not a STIX bundle: no object list")
    try:
        return _parse(bundle["objects"])
    except (KeyError, TypeError, AttributeError) as error:
        # The checks below cover the shapes the loader relies on; this is for
        # whatever else a damaged bundle contains.
        raise BundleError(f"malformed bundle: {type(error).__name__}: {error}") from error


def _parse(raw: list[Any]) -> Release:
    objects = []
    by_id: dict[str, dict[str, Any]] = {}
    for obj in raw:
        if not isinstance(obj, dict):
            continue
        stix_id, stix_type = obj.get("id"), obj.get("type")
        if not isinstance(stix_id, str) or not isinstance(stix_type, str):
            raise BundleError("an object has no usable id or type")
        if stix_id in by_id:
            raise BundleError(f"STIX ID used by more than one object: {stix_id}")
        if stix_type in NAMED_TYPES and not isinstance(obj.get("name"), str):
            raise BundleError(f"{stix_id} has no usable name")
        by_id[stix_id] = obj
        objects.append(obj)
    version, released_on = _release_identity(objects)
    relationships = _Relationships(objects)
    warnings: list[str] = []

    techniques = _techniques(objects, by_id, relationships, warnings)
    entities, ambiguous = _entities(objects, by_id, relationships, warnings)
    return Release(version, released_on, techniques, entities, tuple(warnings), ambiguous)


def _release_identity(objects: list[dict[str, Any]]) -> tuple[str, date | None]:
    collections = [obj for obj in objects if obj.get("type") == "x-mitre-collection"]
    if len(collections) != 1:
        raise BundleError("expected exactly one x-mitre-collection object")
    collection = collections[0]
    if collection["id"] != ENTERPRISE_COLLECTION_ID:
        raise BundleError(
            f"not an Enterprise ATT&CK bundle: collection is {collection.get('name')!r}"
        )
    version = collection.get("x_mitre_version")
    if not isinstance(version, str) or not VERSION_PATTERN.match(version):
        raise BundleError(f"unusable release version {version!r}")
    released_on = None
    if isinstance(modified := collection.get("modified"), str):
        try:
            released_on = datetime.fromisoformat(modified).date()
        except ValueError:
            released_on = None
    return version, released_on


class _Relationships:
    """The two relationship kinds the loader follows, with stale links left out."""

    def __init__(self, objects: list[dict[str, Any]]) -> None:
        self._targets: dict[str, dict[str, set[str]]] = {
            "revoked-by": defaultdict(set),
            "subtechnique-of": defaultdict(set),
        }
        for obj in objects:
            targets = self._targets.get(obj.get("relationship_type", ""))
            if targets is None or obj.get("type") != "relationship":
                continue
            # Old releases keep superseded copies of a link, marked deprecated.
            if obj.get("revoked") or obj.get("x_mitre_deprecated"):
                continue
            source, target = obj.get("source_ref"), obj.get("target_ref")
            if not isinstance(source, str) or not isinstance(target, str):
                raise BundleError(f"relationship {obj['id']} has no usable source or target")
            targets[source].add(target)

    def target(self, kind: str, source_id: str, label: str) -> str | None:
        targets = self._targets[kind].get(source_id, set())
        if len(targets) > 1:
            raise BundleError(f"{label} has {len(targets)} {kind} targets")
        return next(iter(targets), None)


def _list(obj: dict[str, Any], key: str) -> list[Any]:
    """A list-valued property. A bare string here would be read as characters."""
    value = obj.get(key)
    if value is None:
        return []
    if not isinstance(value, list):
        raise BundleError(f"{obj['id']}: {key} is not a list")
    return value


def _text(obj: dict[str, Any], key: str) -> str | None:
    value = obj.get(key)
    if value is not None and not isinstance(value, str):
        raise BundleError(f"{obj['id']}: {key} is not text")
    return value or None


def _mitre_reference(obj: dict[str, Any]) -> tuple[str | None, str | None]:
    for reference in _list(obj, "external_references"):
        if isinstance(reference, dict) and reference.get("source_name") == "mitre-attack":
            url = reference.get("url")
            return reference.get("external_id"), url if isinstance(url, str) else None
    return None, None


def _strings(obj: dict[str, Any], key: str) -> tuple[str, ...]:
    return tuple(item for item in _list(obj, key) if isinstance(item, str) and item.strip())


def _techniques(
    objects: list[dict[str, Any]],
    by_id: dict[str, dict[str, Any]],
    relationships: _Relationships,
    warnings: list[str],
) -> tuple[TechniqueRecord, ...]:
    patterns = [obj for obj in objects if obj.get("type") == "attack-pattern"]
    attack_ids: dict[str, str] = {}
    for obj in patterns:
        attack_id, _ = _mitre_reference(obj)
        if not isinstance(attack_id, str) or not TECHNIQUE_ID_PATTERN.match(attack_id):
            raise BundleError(f"technique {obj['id']} has unusable ATT&CK ID {attack_id!r}")
        attack_ids[obj["id"]] = attack_id
    if len(set(attack_ids.values())) != len(attack_ids):
        seen: set[str] = set()
        duplicates = sorted({a for a in attack_ids.values() if a in seen or seen.add(a)})
        raise BundleError(f"ATT&CK IDs used by more than one technique: {', '.join(duplicates)}")
    known = set(attack_ids.values())

    records = []
    for obj in patterns:
        attack_id = attack_ids[obj["id"]]
        _, url = _mitre_reference(obj)
        revoked = bool(obj.get("revoked"))
        records.append(
            TechniqueRecord(
                attack_id=attack_id,
                stix_id=obj["id"],
                name=obj["name"].strip() or attack_id,
                description=_text(obj, "description"),
                tactics=tuple(
                    phase["phase_name"]
                    for phase in _list(obj, "kill_chain_phases")
                    if isinstance(phase, dict)
                    and phase.get("kill_chain_name") == "mitre-attack"
                    and isinstance(phase.get("phase_name"), str)
                ),
                platforms=_strings(obj, "x_mitre_platforms"),
                data_sources=_strings(obj, "x_mitre_data_sources"),
                detection=_text(obj, "x_mitre_detection"),
                url=url,
                deprecated=bool(obj.get("x_mitre_deprecated")),
                revoked=revoked,
                parent_attack_id=_parent(obj, attack_id, attack_ids, known, relationships),
                revoked_by_attack_id=_revoked_by(
                    obj, attack_id, revoked, attack_ids, by_id, relationships, warnings
                ),
            )
        )
    return tuple(sorted(records, key=lambda record: record.attack_id))


def _parent(
    obj: dict[str, Any],
    attack_id: str,
    attack_ids: dict[str, str],
    known: set[str],
    relationships: _Relationships,
) -> str | None:
    """The parent of a sub-technique, checked against the ID prefix."""
    target = relationships.target("subtechnique-of", obj["id"], attack_id)
    linked = attack_ids.get(target) if target else None
    if target and linked is None:
        raise BundleError(f"{attack_id} is a sub-technique of an object that is not a technique")
    if "." not in attack_id:
        if linked:
            raise BundleError(f"{attack_id} is linked as a sub-technique of {linked}")
        return None
    prefix = attack_id.split(".")[0]
    if linked and linked != prefix:
        raise BundleError(f"{attack_id} is linked as a sub-technique of {linked}, not {prefix}")
    # Revoked and deprecated sub-techniques lose the link; the ID still names the parent.
    if prefix not in known:
        raise BundleError(f"{attack_id} has no parent technique {prefix} in the bundle")
    return prefix


def _revoked_by(
    obj: dict[str, Any],
    attack_id: str,
    revoked: bool,
    attack_ids: dict[str, str],
    by_id: dict[str, dict[str, Any]],
    relationships: _Relationships,
    warnings: list[str],
) -> str | None:
    target = relationships.target("revoked-by", obj["id"], attack_id)
    if target is None:
        if revoked:
            warnings.append(f"{attack_id} is revoked but names no replacement")
        return None
    if not revoked:
        warnings.append(f"{attack_id} has a replacement but is not revoked; link ignored")
        return None
    if target not in attack_ids:
        kind = by_id.get(target, {}).get("type", "a missing object")
        warnings.append(f"{attack_id} is replaced by {kind}, not a technique; link ignored")
        return None
    return attack_ids[target]


def _entities(
    objects: list[dict[str, Any]],
    by_id: dict[str, dict[str, Any]],
    relationships: _Relationships,
    warnings: list[str],
) -> tuple[tuple[EntityRecord, ...], frozenset[tuple[EntityKind, str]]]:
    """Active groups and software, each with the names that belong to it alone.

    Also returns the aliases left out because two entities claim them.

    A revoked object passes its names to the object that replaced it. A name
    claimed by two entities of one kind is given to neither, because an exact
    alias match must identify one entity (design 6.4).
    """
    sources = [obj for obj in objects if obj.get("type") in ENTITY_KINDS]
    active: dict[str, dict[str, Any]] = {}
    used: dict[tuple[EntityKind, str], str] = {}
    canonical: dict[tuple[EntityKind, str], str] = {}
    for obj in sorted(sources, key=lambda obj: obj["id"]):
        if obj.get("revoked") or obj.get("x_mitre_deprecated"):
            continue
        attack_id, _ = _mitre_reference(obj)
        name = obj["name"].strip()
        kind = ENTITY_KINDS[obj["type"]]
        if not isinstance(attack_id, str) or not ENTITY_ID_PATTERN.match(attack_id) or not name:
            warnings.append(f"skipped {obj['id']}: no usable ATT&CK ID or name")
        elif (kind, attack_id) in used:
            warnings.append(f"skipped {name}: {attack_id} is already used by another {kind}")
        elif (kind, name.lower()) in canonical:
            warnings.append(f"skipped {attack_id}: another {kind} is already named {name}")
        else:
            used[kind, attack_id] = obj["id"]
            canonical[kind, name.lower()] = obj["id"]
            active[obj["id"]] = obj

    # Every name an entity could be known by, before conflicts are settled.
    claims: dict[str, dict[str, str]] = {stix_id: {} for stix_id in active}
    for obj in sources:
        owner = _replacement(obj, active, by_id, relationships)
        if owner is None:
            continue
        for name in _names(obj):
            claims[owner].setdefault(name.lower(), name)

    claimants: dict[tuple[EntityKind, str], list[str]] = defaultdict(list)
    for stix_id, names in claims.items():
        kind = ENTITY_KINDS[active[stix_id]["type"]]
        for lowered in names:
            claimants[kind, lowered].append(stix_id)

    records = []
    ambiguous = set()
    for stix_id, obj in active.items():
        kind = ENTITY_KINDS[obj["type"]]
        name = obj["name"].strip()
        aliases = []
        for lowered, alias in sorted(claims[stix_id].items()):
            if lowered == name.lower():
                continue
            holder = canonical.get((kind, lowered))
            if holder is not None:
                other = active[holder]["name"]
                warnings.append(f"alias {alias!r} of {name} is the name of {other}; not added")
            elif len(claimants[kind, lowered]) > 1:
                others = sorted(active[other]["name"] for other in claimants[kind, lowered])
                ambiguous.add((kind, lowered))
                warnings.append(
                    f"alias {alias!r} is shared by {', '.join(others)}; not added to {name}"
                )
            else:
                aliases.append(alias)
        attack_id, _ = _mitre_reference(obj)
        records.append(
            EntityRecord(kind, attack_id, name, _text(obj, "description"), tuple(aliases))
        )
    records.sort(key=lambda record: (record.kind, record.attack_id))
    return tuple(records), frozenset(ambiguous)


def _names(obj: dict[str, Any]) -> Iterator[str]:
    candidates: Iterable[Any] = [obj["name"], *_list(obj, ALIAS_FIELDS[obj["type"]])]
    for candidate in candidates:
        if isinstance(candidate, str) and candidate.strip():
            yield candidate.strip()


def _replacement(
    obj: dict[str, Any],
    active: dict[str, dict[str, Any]],
    by_id: dict[str, dict[str, Any]],
    relationships: _Relationships,
) -> str | None:
    """The active entity that `obj` is, or was revoked in favour of."""
    seen = set()
    current = obj
    while current["id"] not in active:
        if not current.get("revoked") or current["id"] in seen:
            return None
        seen.add(current["id"])
        target = relationships.target("revoked-by", current["id"], current["name"])
        if target is None or by_id.get(target, {}).get("type") not in ENTITY_KINDS:
            return None
        current = by_id[target]
    return current["id"]
