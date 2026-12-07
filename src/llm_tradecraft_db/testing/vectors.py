"""The fixed vectors of the test stack, shared by the seed and the stand-in
embedding server.

A text's vector is made from the subjects its words belong to: each subject
is one axis, weighted by how often its words occur. A little noise derived
from the text is added on every axis, so two different texts never have the
same vector and no two stored units are equally far from a query. The same
text always gives the same vector.

The seed stores vectors made here for report sections and behaviors; the
stand-in answers a search query with a vector made here. A query that uses
a subject's words therefore lands nearest the units about that subject,
whether or not the query's own words occur in them.
"""

import hashlib
import math
import re

from llm_tradecraft_db.db.models.search import EMBEDDING_DIMENSION, MIGRATED_EMBEDDING_MODELS

# The model the vectors are stored under and the stand-in says it is. Search
# compares a query only with vectors whose `model_id` equals the one the
# embedding call reports (`search/query.py`), and this one is registered by a migration.
MODEL_ID = MIGRATED_EMBEDDING_MODELS["cohere"]

# Subject, axis, and the words that belong to it. Words are matched whole,
# in lower case.
SUBJECTS: dict[str, tuple[int, frozenset[str]]] = {
    "credential_access": (
        0,
        frozenset(
            [
                "credential",
                "credentials",
                "lsass",
                "mimikatz",
                "password",
                "passwords",
                "hash",
                "hashes",
                "ntds",
                "dump",
                "dumped",
                "dumping",
                "secrets",
                "kerberos",
            ]
        ),
    ),
    "ransomware": (
        1,
        frozenset(
            [
                "ransomware",
                "ransom",
                "encryption",
                "encrypted",
                "encrypts",
                "encryptor",
                "shadow",
                "vssadmin",
                "extortion",
                "recovery",
                "backups",
            ]
        ),
    ),
    "phishing": (
        2,
        frozenset(
            [
                "phishing",
                "spearphishing",
                "macro",
                "macros",
                "attachment",
                "attachments",
                "lure",
                "email",
                "emails",
                "invoice",
            ]
        ),
    ),
    "persistence": (
        3,
        frozenset(
            ["persistence", "scheduled", "schtasks", "task", "registry", "startup", "autorun"]
        ),
    ),
    "lateral_movement": (
        4,
        frozenset(["lateral", "psexec", "smb", "rdp", "pivot", "pivoting"]),
    ),
    "exfiltration": (
        5,
        frozenset(["exfiltration", "exfiltrated", "rclone", "upload", "uploaded", "cloud"]),
    ),
    "command_and_control": (
        6,
        frozenset(["beacon", "beacons", "c2", "cobalt", "tunnel", "callback"]),
    ),
}

# How large the noise is beside the subjects, both of length one.
NOISE = 0.15

_WORD = re.compile(r"[a-z0-9]+")
_AXIS_OF = {word: axis for axis, words in SUBJECTS.values() for word in words}


def subjects(text: str) -> dict[int, int]:
    """How many of the text's words belong to each axis."""
    found: dict[int, int] = {}
    for word in _WORD.findall(text.lower()):
        axis = _AXIS_OF.get(word)
        if axis is not None:
            found[axis] = found.get(axis, 0) + 1
    return found


def _noise(text: str) -> list[float]:
    """One number from -1 to 1 for each axis, fixed by the text."""
    seed = text.encode("utf-8", "surrogatepass")
    out: list[float] = []
    block = 0
    while len(out) < EMBEDDING_DIMENSION:
        digest = hashlib.sha256(block.to_bytes(4, "big") + seed).digest()
        out.extend((byte - 127.5) / 127.5 for byte in digest)
        block += 1
    return out[:EMBEDDING_DIMENSION]


def _unit(values: list[float]) -> list[float]:
    length = math.sqrt(sum(value * value for value in values))
    return [value / length for value in values]


def vector(text: str) -> list[float]:
    """The vector of a text: of length one, never zero."""
    out = [NOISE * value for value in _unit(_noise(text))]
    weights = subjects(text)
    if weights:
        length = math.sqrt(sum(count * count for count in weights.values()))
        for axis, count in weights.items():
            out[axis] += count / length
    return [round(value, 6) for value in _unit(out)]


def cosine_distance(one: list[float], other: list[float]) -> float:
    return 1.0 - sum(a * b for a, b in zip(one, other, strict=True))
