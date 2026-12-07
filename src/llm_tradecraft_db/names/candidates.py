"""The entities a model is offered for a name (design 6.4): those whose
name is like it, of any kind.

Wider than the look-alikes an operator is shown (`settle.note_look_alikes`),
which differ only in case, spacing or punctuation: a model can tell
`Cobalt Strike Beacon` from `Cobalt Strike`, and has to be shown both to
do it. Offering an entity decides nothing.
"""

import difflib
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

MAX_OFFERED = 8
# Two names this alike are offered (`difflib.SequenceMatcher.ratio`).
SIMILAR = 0.82
# One name inside the other counts when both have this many letters.
CONTAINED_LETTERS = 5

# Letters and digits of any script are kept.
_NOT_LETTERS = re.compile(r"[\W_]+")
_PROGRAM = re.compile(r"\.(exe|dll)$", re.IGNORECASE)


@dataclass(frozen=True)
class Known:
    """One name an entity is known by."""

    entity_id: int
    kind: str
    name: str
    alias: str
    # The alias as it is compared.
    key: str
    lowered: str


@dataclass(frozen=True)
class Offered:
    entity_id: int
    kind: str
    name: str
    # The name of the entity that is like the one asked about.
    known_as: str


def key(name: str) -> str:
    """A name as it is compared: its letters and digits, without a
    trailing `.exe` or `.dll`."""
    return _NOT_LETTERS.sub("", _PROGRAM.sub("", name.strip()).casefold())


def index(names: Iterable[tuple[int, str, str, str]]) -> list[Known]:
    """Every name an entity is known by, as `(entity_id, kind, name,
    known_as)`, ready to compare. An entity's own name is one of them
    whether or not it has an alias row for it."""
    return [
        Known(entity_id, kind, name, alias, key(alias), alias.strip().casefold())
        for entity_id, kind, name, alias in sorted(set(names))
    ]


def _likeness(written: str, written_key: str, known: Known) -> float:
    # The same name, also when it has no letter or digit to compare.
    if known.lowered == written:
        return 1.0
    if not written_key or not known.key:
        return 0.0
    if known.key == written_key:
        return 1.0
    shorter = min(len(written_key), len(known.key))
    if shorter >= CONTAINED_LETTERS and (written_key in known.key or known.key in written_key):
        return 0.9
    matcher = difflib.SequenceMatcher(None, written_key, known.key, autojunk=False)
    # The two cheap bounds first: most pairs are nothing alike.
    if matcher.real_quick_ratio() < SIMILAR or matcher.quick_ratio() < SIMILAR:
        return 0.0
    ratio = matcher.ratio()
    return ratio if ratio >= SIMILAR else 0.0


def look_alikes(known: Sequence[Known], written: str) -> list[Offered]:
    """The entities to offer for a name as a report writes it: the most
    alike first, each once, at most `MAX_OFFERED`."""
    lowered = written.strip().casefold()
    written_key = key(written)
    best: dict[int, tuple[float, Known]] = {}
    for entry in known:
        likeness = _likeness(lowered, written_key, entry)
        if likeness and (entry.entity_id not in best or best[entry.entity_id][0] < likeness):
            best[entry.entity_id] = (likeness, entry)
    ranked = sorted(best.values(), key=lambda found: (-found[0], found[1].entity_id))
    return [
        Offered(entry.entity_id, entry.kind, entry.name, entry.alias)
        for _, entry in ranked[:MAX_OFFERED]
    ]
