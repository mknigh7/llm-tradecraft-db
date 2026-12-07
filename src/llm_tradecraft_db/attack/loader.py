"""Store a parsed ATT&CK release and seed entities from it (design 6.3, 6.4).

The functions work inside the caller's transaction and never commit.
"""

from dataclasses import dataclass, field

from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from llm_tradecraft_db.attack.bundle import EntityRecord, Release, version_key
from llm_tradecraft_db.db.enums import (
    ENTITY_SOURCES_OURS,
    AliasSource,
    EntityKind,
    EntitySource,
)
from llm_tradecraft_db.db.models import AttackVersion, Entity, EntityAlias, Technique


class AttackImportError(Exception):
    """The release cannot be imported or selected."""


# Key of the advisory lock that serializes changes to ATT&CK reference data.
# The number is arbitrary and fixed.
_REFERENCE_DATA_LOCK = 4_815_162_342


def lock_reference_data(session: Session, wait_seconds: float | None = None) -> None:
    """Hold, until the transaction ends, the lock every reference data change takes.

    An import decides what to do from the releases already stored, so two
    at once, or one beside a change of the current release, could each act
    on a list the other is changing. Taking the lock again in the same
    transaction is harmless. Given `wait_seconds`, a longer wait raises an
    `OperationalError`, and that limit then applies to the rest of the
    transaction.
    """
    if wait_seconds is not None:
        session.execute(
            text("SELECT set_config('lock_timeout', :value, true)"),
            {"value": f"{int(wait_seconds * 1000)}ms"},
        )
    session.execute(select(func.pg_advisory_xact_lock(_REFERENCE_DATA_LOCK)))


@dataclass
class SeedResult:
    created: int = 0
    updated: int = 0
    aliases_added: int = 0
    aliases_removed: int = 0
    warnings: list[str] = field(default_factory=list)


@dataclass
class ImportResult:
    version: str
    techniques: int
    is_current: bool
    # None when entities were not seeded because a newer release is present.
    seed: SeedResult | None
    warnings: list[str]


def import_release(
    session: Session,
    release: Release,
    *,
    make_current: bool | None = None,
    job_id: int | None = None,
) -> ImportResult:
    """Store one release's techniques and seed entities from it.

    `make_current` left as None makes the release current only when no
    release is current yet. Entities are not versioned, so they are seeded
    only from the newest release imported so far.
    """
    # Before the releases are read: the rest depends on that list.
    lock_reference_data(session)
    versions = session.scalars(select(AttackVersion.version)).all()
    if release.version in versions:
        raise AttackImportError(f"ATT&CK {release.version} is already imported")
    warnings = list(release.warnings)

    attack_version = AttackVersion(
        version=release.version, released_on=release.released_on, import_job_id=job_id
    )
    session.add(attack_version)
    session.flush()
    _store_techniques(session, attack_version, release)

    if make_current is None:
        make_current = (
            session.scalar(select(AttackVersion.id).where(AttackVersion.is_current)) is None
        )
    if make_current:
        _make_current(session, attack_version)

    seed = None
    newer = [v for v in versions if version_key(v) > version_key(release.version)]
    if newer:
        newest = max(newer, key=version_key)
        warnings.append(f"entities not seeded: ATT&CK {newest} is newer and already imported")
    else:
        seed = seed_entities(session, release.entities, release.ambiguous_aliases)
        warnings.extend(seed.warnings)
    return ImportResult(
        version=release.version,
        techniques=len(release.techniques),
        is_current=attack_version.is_current,
        seed=seed,
        warnings=warnings,
    )


def _store_techniques(session: Session, attack_version: AttackVersion, release: Release) -> None:
    rows: dict[str, Technique] = {}

    def add(records: list) -> None:
        for record in records:
            parent = rows[record.parent_attack_id] if record.parent_attack_id else None
            rows[record.attack_id] = Technique(
                attack_version_id=attack_version.id,
                attack_id=record.attack_id,
                stix_id=record.stix_id,
                name=record.name,
                description=record.description,
                tactics=list(record.tactics),
                platforms=list(record.platforms),
                data_sources=list(record.data_sources),
                detection=record.detection,
                url=record.url,
                deprecated=record.deprecated,
                revoked=record.revoked,
                parent_id=parent.id if parent else None,
            )
        session.add_all(rows[record.attack_id] for record in records)
        session.flush()

    # A sub-technique row needs its parent's key, so parents go in first.
    add([record for record in release.techniques if record.parent_attack_id is None])
    add([record for record in release.techniques if record.parent_attack_id is not None])
    for record in release.techniques:
        if record.revoked_by_attack_id:
            rows[record.attack_id].revoked_by_id = rows[record.revoked_by_attack_id].id
    session.flush()


def set_current(session: Session, version: str) -> AttackVersion:
    """Make an imported release the target for new mappings."""
    lock_reference_data(session)
    attack_version = session.scalar(select(AttackVersion).where(AttackVersion.version == version))
    if attack_version is None:
        raise AttackImportError(f"ATT&CK {version} is not imported")
    _make_current(session, attack_version)
    return attack_version


def _make_current(session: Session, attack_version: AttackVersion) -> None:
    # Clear the old flag first; only one row may hold it at a time.
    session.execute(
        update(AttackVersion)
        .where(AttackVersion.is_current, AttackVersion.id != attack_version.id)
        .values(is_current=False)
    )
    attack_version.is_current = True
    session.flush()
    session.expire_all()


def seed_entities(
    session: Session,
    records: tuple[EntityRecord, ...],
    ambiguous_aliases: frozenset[tuple[EntityKind, str]] = frozenset(),
) -> SeedResult:
    """Create or update entities and aliases from ATT&CK groups and software.

    Our data wins. An entity an operator created, or a model's answer
    about a name did, keeps its name and description, and a name or alias that belongs to a different entity is
    reported and left alone. The one thing removed is an alias that an
    earlier release seeded and that no longer identifies its entity: it is
    now claimed by two entities (`ambiguous_aliases`), or is the name of a
    new one.
    """
    result = SeedResult()
    entities = session.scalars(select(Entity)).all()
    by_id = {e.id: e for e in entities}
    by_attack_id = {(e.kind, e.attack_id): e for e in entities if e.attack_id}
    attack_id_kinds = {e.attack_id: e.kind for e in entities if e.attack_id}
    by_name = {(e.kind, e.name.lower()): e for e in entities}
    alias_rows = {
        (alias.kind, alias.alias.lower()): alias for alias in session.scalars(select(EntityAlias))
    }

    def holder_of(key: tuple[str, str]) -> Entity | None:
        """The entity a name resolves to, as its name or as one of its aliases."""
        if key in by_name:
            return by_name[key]
        return by_id[alias_rows[key].entity_id] if key in alias_rows else None

    def add_alias(entity: Entity, alias: str) -> None:
        # An entity made here may lack the alias row for its own name. That
        # row is ours as the entity is: an operator's, or a model's.
        own_name = alias == entity.name and entity.source in ENTITY_SOURCES_OURS
        row = EntityAlias(
            entity_id=entity.id,
            kind=entity.kind,
            alias=alias,
            source=AliasSource(entity.source) if own_name else AliasSource.ATTACK,
        )
        session.add(row)
        alias_rows[entity.kind, alias.lower()] = row
        result.aliases_added += 1

    def remove_alias(key: tuple[str, str], reason: str) -> None:
        row = alias_rows.pop(key)
        result.warnings.append(
            f"alias {row.alias!r} removed from {by_id[row.entity_id].name}: {reason}"
        )
        # The row may have been added earlier in this run and not stored yet.
        session.flush()
        session.delete(row)
        # The name may be inserted again for another entity.
        session.flush()
        result.aliases_removed += 1

    def seeded_alias(key: tuple[str, str]) -> bool:
        """Whether the name is an alias from ATT&CK and no entity's own name."""
        row = alias_rows.get(key)
        return row is not None and row.source == AliasSource.ATTACK and key not in by_name

    # Entities already stored go first, so that one giving up a name in this
    # release has done so before a new entity asks for it.
    known = [r for r in records if (r.kind, r.attack_id) in by_attack_id]
    new = [r for r in records if (r.kind, r.attack_id) not in by_attack_id]
    for record in (*known, *new):
        label = f"{record.attack_id} {record.name}"
        name_key = (record.kind, record.name.lower())
        entity = by_attack_id.get((record.kind, record.attack_id))
        names = [record.name, *record.aliases]

        if entity is None:
            other_kind = attack_id_kinds.get(record.attack_id)
            if other_kind is not None:
                result.warnings.append(f"skipped {label}: already stored as a {other_kind}")
                continue
            if seeded_alias(name_key):
                remove_alias(name_key, f"it is now the name of {record.attack_id}")
            holder = holder_of(name_key)
            if holder is None:
                entity = Entity(
                    kind=record.kind,
                    name=record.name,
                    description=record.description,
                    source=EntitySource.ATTACK,
                    attack_id=record.attack_id,
                )
                session.add(entity)
                session.flush()
                by_id[entity.id] = entity
                by_name[name_key] = entity
                result.created += 1
            elif name_key in by_name and holder.attack_id is None:
                # This entity was made here before ATT&CK listed it. It
                # stays ours: only an empty description is filled.
                entity = holder
                entity.attack_id = record.attack_id
                entity.description = entity.description or record.description
                result.updated += 1
            elif name_key in by_name:
                result.warnings.append(f"skipped {label}: the name belongs to {holder.attack_id}")
                continue
            else:
                result.warnings.append(f"skipped {label}: the name is an alias of {holder.name}")
                continue
            by_attack_id[record.kind, record.attack_id] = entity
            attack_id_kinds[record.attack_id] = record.kind
        elif entity.source in ENTITY_SOURCES_OURS:
            if record.description and not entity.description:
                entity.description = record.description
                result.updated += 1
        else:
            changed = False
            if entity.name != record.name:
                if holder_of(name_key) not in (None, entity):
                    result.warnings.append(
                        f"{entity.attack_id} keeps the name {entity.name}: "
                        f"{record.name} belongs to another {record.kind}"
                    )
                    names.remove(record.name)
                else:
                    # The old name stays behind as an alias, unless this
                    # release has two entities claiming it.
                    if (entity.kind, entity.name.lower()) not in ambiguous_aliases:
                        names.append(entity.name)
                    del by_name[entity.kind, entity.name.lower()]
                    entity.name = record.name
                    by_name[name_key] = entity
                    row = alias_rows.get(name_key)
                    if row is not None and row.source == AliasSource.ATTACK:
                        # Follow a change of capitalization.
                        row.alias = record.name
                    changed = True
            if record.description and entity.description != record.description:
                entity.description = record.description
                changed = True
            result.updated += changed

        for alias in dict.fromkeys((entity.name, *names)):
            key = (record.kind, alias.lower())
            holder = holder_of(key)
            if holder is None or (holder is entity and key not in alias_rows):
                add_alias(entity, alias)
            elif holder is not entity:
                result.warnings.append(
                    f"alias {alias!r} of {label} belongs to {holder.name}; not added"
                )

    # After the renames above, so that a name an entity has just given up is
    # treated as the alias it now is.
    for key in sorted(ambiguous_aliases):
        if seeded_alias(key):
            remove_alias(key, "more than one entity now uses it")
    session.flush()
    return result
