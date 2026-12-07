"""One form for the addresses of one page, so that two of them can be compared.

A feed, a redirect and an operator each write the address of an article a
little differently: another case in the host, a tracking parameter, a
trailing slash. `normalize` removes those differences. Its result is only
ever compared and stored beside the address as given; nothing is fetched
from it.
"""

import hashlib
import re
from collections.abc import Iterable
from urllib.parse import quote, urlsplit

from sqlalchemy import func, select
from sqlalchemy.orm import Session

DEFAULT_PORTS = {"http": 80, "https": 443}
# Query parameters that say where a reader came from, not which page it is.
TRACKING_NAMES = frozenset({"fbclid", "gclid", "ref"})
TRACKING_PREFIXES = ("utm_", "mc_")
# As the fetch function writes a path and a query (`ingest/fetch.py`), so
# an address as given and the same address as fetched come out alike.
_SAFE = "/%:@!$&'()*+,;=~-._"
# `%c3` and `%C3` are one byte.
_ESCAPE = re.compile("%[0-9a-fA-F]{2}")


def _quoted(value: str, safe: str) -> str:
    return _ESCAPE.sub(lambda escape: escape.group().upper(), quote(value, safe=safe))


def _tracking(name: str) -> bool:
    name = name.lower()
    return name in TRACKING_NAMES or name.startswith(TRACKING_PREFIXES)


def _query(query: str) -> str:
    kept = []
    for pair in query.split("&"):
        name, separator, value = pair.partition("=")
        if pair and not _tracking(name):
            kept.append((name, separator, value))
    return "&".join(name + separator + value for name, separator, value in sorted(kept))


def normalize(url: object) -> str | None:
    """The address in its one form, or None for what is not a web address.

    Lower-case scheme and host, no default port, no fragment, no tracking
    parameters, the query sorted, no trailing slash. Never raises.
    """
    if not isinstance(url, str) or not url:
        return None
    if any(character.isspace() or ord(character) < 0x20 for character in url):
        return None
    try:
        parts = urlsplit(url)
        port = parts.port
        scheme = parts.scheme.lower()
        if scheme not in DEFAULT_PORTS or not parts.hostname:
            return None
        if parts.username is not None or parts.password is not None:
            return None
        host = parts.hostname.encode("idna").decode("ascii").lower()
        path = _quoted(parts.path, _SAFE).rstrip("/")
        query = _query(_quoted(parts.query, _SAFE + "?"))
    except ValueError:  # a UnicodeError is one: a bad host name, half a surrogate pair
        return None
    if ":" in host:  # an IPv6 literal
        host = f"[{host}]"
    if port is not None and port != DEFAULT_PORTS[scheme]:
        host = f"{host}:{port}"
    return f"{scheme}://{host}{path}" + (f"?{query}" if query else "")


def _lock_key(url: str) -> int:
    """A signed 64-bit key for an address, the same in every process."""
    digest = hashlib.sha256(f"report-url:{url}".encode()).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


def lock(session: Session, urls: Iterable[str | None]) -> None:
    """Hold, until the transaction ends, the lock of each normalized address.

    Whoever is about to create a report for an address takes its lock
    first and then looks for a report that has it, so two of them decide
    one after the other (design 6.12). The locks are taken in sorted
    order. In a transaction that also locks rows the order is: the report,
    the job, these locks, then a feed item.
    """
    for url in sorted({url for url in urls if url is not None}):
        session.execute(select(func.pg_advisory_xact_lock(_lock_key(url))))
