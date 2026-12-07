"""Reading an RSS 2.0, Atom or RDF (RSS 1.0) feed (design 6.12).

A feed is untrusted. It is parsed with entities left unexpanded, no DTD
loaded and no network, and nothing in it is kept at more than a stated
length. The parser reads bytes it is given; it never fetches.
"""

import email.utils
from collections.abc import Collection, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cache
from itertools import islice
from urllib.parse import urljoin, urlsplit

import lxml.html
from lxml import etree

from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.ingest.fetch import MAX_URL_LENGTH, check_url
from llm_tradecraft_db.jobs.failures import FailureCode

MAX_ENTRIES = 500
MAX_TITLE = 500
MAX_SUMMARY = 2000
MAX_GUID = 2000
# Markup longer than this is cut before it is parsed for its text.
MAX_MARKUP = 200_000

# Of one entry: how many children with one name are looked at.
MAX_SAME_NAME = 20
# A summary with more hidden elements than this is not read.
MAX_HIDDEN = 1000

_RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
_XML_BASE = "{http://www.w3.org/XML/1998/namespace}base"
# The vocabularies an entry's own fields come from: RSS 2.0 has none, then
# RSS 1.0 and 0.9, Atom 1.0 and 0.3, and the two modules for a full text
# and a date. An element of any other vocabulary is not a field: a
# `media:title` is the title of a picture, not of the article.
_NAMESPACES = (
    None,
    _RDF,
    "http://purl.org/rss/1.0/",
    "http://my.netscape.com/rdf/simple/0.9/",
    "http://www.w3.org/2005/Atom",
    "http://purl.org/atom/ns#",
    "http://purl.org/rss/1.0/modules/content/",
    "http://purl.org/dc/elements/1.1/",
)
_RSS_FIELDS = ("guid", "link", "title", "description", "encoded", "pubDate", "date")
_ATOM_FIELDS = ("id", "link", "title", "summary", "content", "published", "updated")
# Markup whose text is not the reader's, in any vocabulary.
_HIDDEN = ("{*}script", "{*}style", "{*}SCRIPT", "{*}STYLE")
_NOT_ELEMENTS = (etree._Entity, etree._Comment, etree._ProcessingInstruction)
# In a description's HTML, as the HTML parser names them.
_HTML_HIDDEN = frozenset({"script", "style"})
_HTML_BLOCKS = frozenset(
    [
        "address",
        "article",
        "aside",
        "blockquote",
        "br",
        "dd",
        "div",
        "dl",
        "dt",
        "figcaption",
        "figure",
        "footer",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "header",
        "hr",
        "li",
        "main",
        "ol",
        "p",
        "pre",
        "section",
        "table",
        "td",
        "th",
        "tr",
        "ul",
    ]
)


class FeedError(Exception):
    """The bytes are not a feed this parser reads. Carries a failure code
    and nothing of the content."""

    def __init__(self, code: FailureCode = FailureCode.FEED_INVALID) -> None:
        super().__init__(code.value)
        self.code = code


@dataclass(frozen=True)
class Entry:
    guid: str
    link: str
    title: str | None
    summary: str | None
    # Aware; None when the entry has no date or one that cannot be read.
    published_at: datetime | None


@dataclass(frozen=True)
class Parsed:
    # Newest first; entries with no date after the dated ones, in the
    # order the feed has them.
    items: list[Entry]
    # Entries with no link this service would fetch.
    left_out: int


def _parser() -> etree.XMLParser:
    return etree.XMLParser(
        resolve_entities=False,
        no_network=True,
        load_dtd=False,
        dtd_validation=False,
        huge_tree=False,
        recover=False,
        remove_comments=True,
        remove_pis=True,
    )


def _split(element: etree._Element) -> tuple[str | None, str]:
    """An element's namespace and its name."""
    tag = element.tag
    if tag.startswith("{"):
        namespace, _, name = tag[1:].partition("}")
        return namespace, name
    return None, tag


@cache
def _tags(names: tuple[str, ...]) -> tuple[str, ...]:
    """The names in every feed vocabulary, as lxml matches tags."""
    return tuple(
        f"{{{namespace}}}{name}" if namespace else name
        for namespace in _NAMESPACES
        for name in names
    )


def _named(element: etree._Element, *names: str) -> Iterator[etree._Element]:
    """The children with one of the names in a feed vocabulary, one at a time.

    lxml compares the tags itself. Reading each child's tag here would
    build a string as long as its namespace for every child, so an entry
    with many children in one long namespace would take very long.
    """
    return element.iterchildren(*_tags(names))


def _text(element: etree._Element | None, hidden: Collection[etree._Element] = frozenset()) -> str:
    """The text inside an element, whatever markup it holds. An entity
    reference adds nothing, and neither does an element in `hidden`."""
    if element is None:
        return ""
    parts = [element.text or ""]
    for child in element:
        if not isinstance(child, _NOT_ELEMENTS) and child not in hidden:
            parts.append(_text(child, hidden))
        parts.append(child.tail or "")
    return "".join(parts)


def _visible_text(element: etree._Element) -> str:
    """The text inside markup written as XML, without scripts and styles."""
    hidden = set(islice(element.iter(*_HIDDEN), MAX_HIDDEN + 1))
    return "" if len(hidden) > MAX_HIDDEN else _text(element, hidden)


Fields = dict[str, list[etree._Element]]


def _fields(entry: etree._Element, wanted: tuple[str, ...]) -> Fields:
    """An entry's children by name, read once."""
    found: Fields = {}
    for child in _named(entry, *wanted):
        same = found.setdefault(_split(child)[1], [])
        if len(same) < MAX_SAME_NAME:
            same.append(child)
    return found


def _first(found: Fields, *names: str) -> etree._Element | None:
    """The first child with one of the names, the names in order of preference."""
    for name in names:
        if name in found:
            return found[name][0]
    return None


def _one_line(value: str, limit: int) -> str | None:
    """One line of printable text, cut to length; None if nothing is left."""
    value = " ".join(text_rules.clean(value).split())
    value = "".join(character for character in value if character.isprintable())
    return value[:limit].rstrip() or None


def _html_text(element: etree._Element, parts: list[str]) -> None:
    """Collect the reader's text of parsed HTML: none of a script or a
    style, and a space where a block or a line ends."""
    parts.append(element.text or "")
    for child in element:
        tag = child.tag
        if isinstance(tag, str) and tag not in _HTML_HIDDEN:
            edge = " " if tag in _HTML_BLOCKS else ""
            parts.append(edge)
            _html_text(child, parts)
            parts.append(edge)
        parts.append(child.tail or "")


def _without_markup(value: str) -> str:
    """The text of a piece of HTML, as a description usually is."""
    value = value[:MAX_MARKUP]
    if "<" not in value and "&" not in value:
        return value
    try:
        tree = lxml.html.fromstring(f"<div>{value}</div>")
    except etree.LxmlError, ValueError:
        return ""
    parts: list[str] = []
    try:
        _html_text(tree, parts)
    except RecursionError:
        return ""
    return "".join(parts)


def _date(value: str) -> datetime | None:
    value = value.strip()
    if not value:
        return None
    try:
        found = datetime.fromisoformat(value)
    except ValueError:
        found = None
    try:
        if found is None:
            found = email.utils.parsedate_to_datetime(value)
        return found.replace(tzinfo=UTC) if found.tzinfo is None else found.astimezone(UTC)
    except TypeError, ValueError, OverflowError:
        return None


def _reference(value: str) -> str | None:
    """A link or a base as written, or None for one that is not kept.

    Checked before it is joined to anything: joining drops a tab or a
    newline inside an address, and what is left would pass as another one.
    """
    value = value.strip()
    if not value or len(value) > MAX_URL_LENGTH:
        return None
    if any(character.isspace() or not character.isprintable() for character in value):
        return None
    return value


def _link(candidate: str, base_url: str) -> str | None:
    """The address made absolute, or None if this service would not fetch it."""
    candidate = _reference(candidate)
    if candidate is None:
        return None
    try:
        link = urljoin(base_url, candidate)
        check_url(link)
    except ValueError:
        return None
    return link if link.isprintable() else None


def _base(base_url: str, *bases: str | None) -> str | None:
    """Where an Atom link is resolved from: the `xml:base` values around
    it, outermost first, starting from where the feed came from. None when
    one of them cannot be used. An empty one changes nothing."""
    try:
        for value in bases:
            if value is None or not value.strip():
                continue
            value = _reference(value)
            if value is None:
                return None
            base_url = urljoin(base_url, value)
    except ValueError:
        return None
    return base_url


def _rebased(href: str, base_url: str | None) -> str:
    """An Atom link made absolute; empty when it cannot be."""
    if base_url is None or _reference(href) is None:
        return ""
    try:
        link = urljoin(base_url, href.strip())
    except ValueError:
        return ""
    # A base that nothing can be joined to leaves the link relative.
    return link if urlsplit(link).scheme else ""


def _rss_summary(element: etree._Element | None) -> str:
    """A description is HTML by convention: escaped, or written as markup."""
    if element is None:
        return ""
    if next(element.iterchildren(etree.Element), None) is not None:
        return _visible_text(element)
    return _without_markup(_text(element))


def _atom_summary(element: etree._Element | None) -> str:
    """An Atom text construct says what it holds; plain text if it does not."""
    if element is None:
        return ""
    kind = (element.get("type") or "text").partition(";")[0].strip().lower()
    if kind in ("html", "text/html"):
        return _without_markup(_text(element))
    if kind in ("xhtml", "application/xhtml+xml"):
        return _visible_text(element)
    if kind == "text" or kind.startswith("text/"):
        return _text(element)
    return ""


Raw = tuple[str, str, str, str, str]


def _rss_fields(item: etree._Element) -> Raw:
    found = _fields(item, _RSS_FIELDS)
    guid = _first(found, "guid")
    # An `atom:link` with no text may stand before the item's own link.
    link = next((text for text in map(_text, found.get("link", [])) if text.strip()), "")
    if not link and guid is not None and guid.get("isPermaLink", "true") != "false":
        link = _text(guid)
    return (
        _text(guid) or item.get(f"{{{_RDF}}}about", ""),
        link,
        _text(_first(found, "title")),
        _rss_summary(_first(found, "description", "encoded")),
        _text(_first(found, "pubDate", "date")),
    )


def _atom_fields(entry: etree._Element, base_url: str, feed_base: str | None) -> Raw:
    found = _fields(entry, _ATOM_FIELDS)
    entry_base = _base(base_url, feed_base, entry.get(_XML_BASE))
    link = ""
    # The first alternate this service would fetch: an entry may also offer
    # the article in a form or at an address it would not.
    for candidate in found.get("link", []):
        if candidate.get("rel", "alternate") != "alternate" or not candidate.get("href"):
            continue
        link = _rebased(
            candidate.get("href"),
            _base(entry_base, candidate.get(_XML_BASE)) if entry_base else None,
        )
        if _link(link, base_url) is not None:
            break
    return (
        _text(_first(found, "id")),
        link,
        _text(_first(found, "title")),
        _atom_summary(_first(found, "summary", "content")),
        _text(_first(found, "published", "updated")),
    )


def _entries(root: etree._Element, base_url: str) -> Iterator[Raw]:
    """Each entry's guid, link, title, summary and date, as the feed writes them."""
    namespace, kind = _split(root)
    if kind == "rss" and namespace is None:
        for channel in _named(root, "channel"):
            for item in _named(channel, "item"):
                yield _rss_fields(item)
    elif kind == "RDF" and namespace == _RDF:
        # RDF is used for much else; a feed has a channel or an item.
        if next(_named(root, "channel", "item"), None) is None:
            raise FeedError
        for item in _named(root, "item"):
            yield _rss_fields(item)
    elif kind == "feed" and namespace in _NAMESPACES:
        # Read once: it is the same for every entry.
        feed_base = root.get(_XML_BASE)
        for entry in _named(root, "entry"):
            yield _atom_fields(entry, base_url, feed_base)
    else:
        raise FeedError


def parse(data: bytes, base_url: str) -> Parsed:
    """The entries of a feed, or FeedError for what is not one.

    `base_url` is where the bytes came from, after redirects: a relative
    link is resolved against it.
    """
    try:
        root = etree.fromstring(data, _parser())
    except etree.LxmlError, ValueError:
        raise FeedError from None
    if root is None:
        raise FeedError
    items: list[Entry] = []
    seen: set[str] = set()
    left_out = 0
    try:
        for guid, link, title, summary, date in islice(_entries(root, base_url), MAX_ENTRIES):
            address = _link(link, base_url)
            if address is None:
                left_out += 1
                continue
            guid = _one_line(guid, MAX_GUID + 1)
            if guid is None or len(guid) > MAX_GUID:
                guid = address
            if guid in seen:
                continue
            seen.add(guid)
            items.append(
                Entry(
                    guid=guid,
                    link=address,
                    title=_one_line(title, MAX_TITLE),
                    summary=_one_line(summary, MAX_SUMMARY),
                    published_at=_date(date),
                )
            )
    except etree.LxmlError, RecursionError:
        raise FeedError from None
    dated = sorted(
        (item for item in items if item.published_at is not None),
        key=lambda item: item.published_at,
        reverse=True,
    )
    return Parsed(
        items=dated + [item for item in items if item.published_at is None], left_out=left_out
    )
