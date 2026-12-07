"""`feeds/parse.py`: RSS 2.0, Atom and RDF, read as untrusted input."""

import time
from datetime import UTC, datetime
from pathlib import Path

import pytest
from lxml import etree

from llm_tradecraft_db.feeds import parse as parse_module
from llm_tradecraft_db.feeds.parse import MAX_ENTRIES, MAX_SUMMARY, FeedError, parse

FIXTURES = Path(__file__).parent / "fixtures" / "feeds"
FEED_URL = "https://vendor.example/feed.xml"


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def rss(items: str) -> bytes:
    return f'<rss version="2.0"><channel><title>T</title>{items}</channel></rss>'.encode()


def item(number: int, link: str | None = None, guid: str | None = None, extra: str = "") -> str:
    link = link if link is not None else f"https://vendor.example/{number}"
    guid = f"<guid>{guid}</guid>" if guid is not None else ""
    return f"<item><title>Post {number}</title><link>{link}</link>{guid}{extra}</item>"


def test_rss2_items_are_read_newest_first() -> None:
    parsed = parse(fixture("rss2.xml"), FEED_URL)
    assert parsed.left_out == 0
    second, third, first = parsed.items
    # Newest first: 11, 10 and 9 November.
    assert [entry.published_at for entry in parsed.items] == [
        datetime(2026, 11, 11, 13, 0, tzinfo=UTC),
        datetime(2026, 11, 10, 9, 15, tzinfo=UTC),
        datetime(2026, 11, 9, 8, 30, tzinfo=UTC),
    ]
    assert all(entry.published_at.tzinfo is not None for entry in parsed.items)
    assert (first.guid, first.link) == ("vendor-post-1", "https://vendor.example/blog/a")
    # No guid: the link stands in. The relative link is made absolute.
    assert second.link == "https://vendor.example/blog/b"
    assert second.guid == second.link
    assert third.title == 'Operation Example: scheduled tasks & "sideloading"'
    assert third.summary == "The actor ran schtasks to persist."
    assert "<" not in third.summary and "alert" not in third.summary


def test_atom_takes_the_alternate_link_the_id_and_the_published_date() -> None:
    first, second = parse(fixture("atom.xml"), "https://research.example/atom.xml").items
    assert first.link == "https://research.example/posts/2"
    assert first.published_at == datetime(2026, 11, 11, 10, 0, tzinfo=UTC)
    assert first.summary == "The content stands in for a summary."
    assert second.link == "https://research.example/posts/1"
    assert second.guid == "urn:uuid:1225c695-cfb8-4ebb-aaaa-80da344efa6a"
    # `published`, not the later `updated`.
    assert second.published_at == datetime(2026, 11, 10, 10, 0, tzinfo=UTC)
    assert second.summary == "An injection chain."


def test_rdf_items_have_link_guid_and_date() -> None:
    parsed = parse(fixture("rdf.xml"), "https://lab.example/rss")
    assert [(entry.guid, entry.link, entry.published_at) for entry in parsed.items] == [
        (
            "https://lab.example/notes/2#about",
            "https://lab.example/notes/2",
            datetime(2026, 11, 9, 7, 0, tzinfo=UTC),
        ),
        (
            "https://lab.example/notes/1#about",
            "https://lab.example/notes/1",
            datetime(2026, 11, 8, 7, 0, tzinfo=UTC),
        ),
    ]
    assert parsed.items[0].title == "Second note"


def test_a_declared_character_set_is_used() -> None:
    (entry,) = parse(fixture("latin1.xml"), "https://cafe.example/feed").items
    assert entry.title == "Résumé d'une opération"
    assert entry.published_at is None


def test_a_long_description_is_cut() -> None:
    long = ("words " * 834)[:5000]
    (entry,) = parse(rss(item(1, extra=f"<description>{long}</description>")), FEED_URL).items
    assert len(long) == 5000
    assert len(entry.summary) == MAX_SUMMARY == 2000
    assert long.startswith(entry.summary)


def test_links_this_service_would_not_fetch_are_left_out() -> None:
    body = rss(
        item(1, link="javascript:alert(1)")
        + item(2, link="ftp://x.example/a")
        + item(3, link="http://user:pw@x.example/a")
        + item(4)
    )
    parsed = parse(body, FEED_URL)
    assert [entry.link for entry in parsed.items] == ["https://vendor.example/4"]
    assert parsed.left_out == 3


def test_one_guid_twice_is_one_item() -> None:
    body = rss(item(1, guid="same") + item(2, guid="same") + item(3, guid="other"))
    assert [entry.guid for entry in parse(body, FEED_URL).items] == ["same", "other"]


def test_a_feed_with_no_entries_has_no_items() -> None:
    parsed = parse(rss(""), FEED_URL)
    assert (parsed.items, parsed.left_out) == ([], 0)


def test_at_most_500_entries_are_read() -> None:
    parsed = parse(rss("".join(item(number) for number in range(600))), FEED_URL)
    assert len(parsed.items) == MAX_ENTRIES == 500
    # The first 500 of the document, in its order: none has a date.
    assert parsed.items[0].link == "https://vendor.example/0"
    assert parsed.items[-1].link == "https://vendor.example/499"


def test_undated_entries_follow_the_dated_ones_in_document_order() -> None:
    dated = "<pubDate>Mon, 09 Nov 2026 08:30:00 GMT</pubDate>"
    body = rss(item(1) + item(2, extra="<pubDate>not a date</pubDate>") + item(3, extra=dated))
    parsed = parse(body, FEED_URL)
    assert [entry.title for entry in parsed.items] == ["Post 3", "Post 1", "Post 2"]
    assert [entry.published_at is None for entry in parsed.items] == [False, True, True]


@pytest.mark.parametrize(
    "data",
    [
        b"<!DOCTYPE html><html><head><title>A page</title></head><body><p>Hi<br></body></html>",
        b"<html><body><p>A well-formed page</p></body></html>",
        b"not xml",
        b"",
    ],
    ids=["html", "xhtml", "not-xml", "empty"],
)
def test_what_is_not_a_feed_is_a_feed_error(data: bytes) -> None:
    with pytest.raises(FeedError) as caught:
        parse(data, FEED_URL)
    # A code and nothing of the content.
    assert str(caught.value) == "feed_invalid"


def fields(parsed) -> list[str]:
    return [
        str(value)
        for entry in parsed.items
        for value in (entry.guid, entry.link, entry.title, entry.summary)
    ]


class Resolved(etree.Resolver):
    """Records what the parser asks to have loaded: an external entity, a DTD."""

    def __init__(self) -> None:
        self.asked: list[str] = []

    def resolve(self, system_url, public_id, context):
        # Nothing is returned, so the default loader takes over.
        self.asked.append(system_url)


def test_an_external_entity_is_not_read(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    secret = tmp_path / "secret.txt"
    secret.write_text("MARKER-7f3a")
    data = fixture("xxe.xml").replace(b"SECRET_PATH", str(secret).encode())
    assert str(secret).encode() in data

    # The instrument works: a parser that expands entities asks for the
    # file, and its content is then in the document.
    control = Resolved()
    expanding = etree.XMLParser(resolve_entities=True)
    expanding.resolvers.add(control)
    assert "MARKER-7f3a" in etree.tostring(etree.fromstring(data, expanding)).decode()
    assert control.asked == [f"file://{secret}"]

    asked = Resolved()
    hardened = parse_module._parser

    def watched() -> etree.XMLParser:
        parser = hardened()
        parser.resolvers.add(asked)
        return parser

    monkeypatch.setattr(parse_module, "_parser", watched)
    parsed = parse(data, "https://evil.example/feed")
    (entry,) = parsed.items
    assert asked.asked == []
    assert entry.title == "Before after"
    assert entry.summary == "Summary end"
    assert all("MARKER" not in value for value in fields(parsed))


def test_an_external_entity_in_an_attribute_is_refused(tmp_path: Path) -> None:
    secret = tmp_path / "secret.txt"
    secret.write_text("MARKER-7f3a")
    data = (
        f'<!DOCTYPE feed [<!ENTITY xxe SYSTEM "file://{secret}">]>'
        '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>1</id>'
        '<link href="https://evil.example/&xxe;"/></entry></feed>'
    ).encode()
    with pytest.raises(FeedError):
        parse(data, "https://evil.example/feed")


def test_nested_entities_are_not_expanded() -> None:
    started = time.monotonic()
    try:
        parsed = parse(fixture("laughs.xml"), "https://evil.example/feed")
    except FeedError:
        parsed = None
    assert time.monotonic() - started < 1.0
    if parsed is not None:
        assert all(len(value) <= 2000 for value in fields(parsed))


def test_nested_entities_in_an_attribute_do_not_grow_without_bound() -> None:
    entities = '<!ENTITY a0 "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa">' + "".join(
        f'<!ENTITY a{level} "{f"&a{level - 1};" * 10}">' for level in range(1, 10)
    )
    data = (
        f"<!DOCTYPE feed [{entities}]>"
        '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>1</id>'
        '<link href="https://evil.example/&a9;"/></entry></feed>'
    ).encode()
    started = time.monotonic()
    try:
        parsed = parse(data, "https://evil.example/feed")
    except FeedError:
        parsed = None
    assert time.monotonic() - started < 1.0
    if parsed is not None:
        assert all(len(value) <= 2000 for value in fields(parsed))


def test_an_rss_item_takes_its_own_link_not_an_atom_link_before_it() -> None:
    body = (
        b'<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><item>'
        b'<atom:link rel="self" href="https://vendor.example/api/1"/>'
        b"<link>https://vendor.example/1</link></item></channel></rss>"
    )
    assert [entry.link for entry in parse(body, FEED_URL).items] == ["https://vendor.example/1"]


def test_an_rss_item_with_no_link_takes_a_guid_that_is_a_permalink() -> None:
    body = rss(
        "<item><title>A</title><guid>https://vendor.example/a</guid></item>"
        '<item><title>B</title><guid isPermaLink="false">b-1</guid></item>'
    )
    parsed = parse(body, FEED_URL)
    assert [(entry.guid, entry.link) for entry in parsed.items] == [
        ("https://vendor.example/a", "https://vendor.example/a")
    ]
    assert parsed.left_out == 1


def test_no_more_than_the_limit_of_entries_is_looked_at(monkeypatch: pytest.MonkeyPatch) -> None:
    read = []
    fields_of = parse_module._rss_fields
    monkeypatch.setattr(
        parse_module, "_rss_fields", lambda element: read.append(1) or fields_of(element)
    )
    parse(rss("".join(item(number) for number in range(600))), FEED_URL)
    assert len(read) == MAX_ENTRIES


def test_a_feed_of_very_many_entries_is_read_quickly() -> None:
    started = time.monotonic()
    parsed = parse(rss("<item/>" * 700_000), FEED_URL)
    crowded = rss(item(1, extra="<a/>" * 1_000_000))
    assert len(parse(crowded, FEED_URL).items) == 1
    assert time.monotonic() - started < 5.0
    assert (parsed.items, parsed.left_out) == ([], MAX_ENTRIES)


@pytest.mark.parametrize(
    "date",
    [
        "09 Nov 1794211200000 08:30:00 GMT",
        "Mon, 09 Nov 2026 08:30:00 +999999999",
        "99999-01-01T00:00:00Z",
        "0001-01-01T00:00:00+23:59",
    ],
)
def test_a_date_out_of_range_is_no_date(date: str) -> None:
    body = rss(item(1, extra=f"<pubDate>{date}</pubDate>") + item(2))
    parsed = parse(body, FEED_URL)
    assert [entry.title for entry in parsed.items] == ["Post 1", "Post 2"]
    assert parsed.items[0].published_at is None or parsed.items[0].published_at.tzinfo is not None


def test_a_link_with_a_control_character_is_left_out() -> None:
    body = rss(item(1, link="https://vendor.example/a&#x9b;b") + item(2))
    parsed = parse(body, FEED_URL)
    assert [entry.link for entry in parsed.items] == ["https://vendor.example/2"]
    assert parsed.left_out == 1


def test_a_guid_is_one_line_of_printable_text() -> None:
    body = rss(item(1, guid="A\nB\tC&#x9b;D") + item(2, guid="&#x9b;"))
    assert [entry.guid for entry in parse(body, FEED_URL).items] == [
        "A B CD",
        "https://vendor.example/2",
    ]


def test_a_title_keeps_no_control_or_direction_character() -> None:
    body = rss("<item><title>Re&#x202e;port&#x9b;31m\n two</title><link>/a</link></item>")
    (entry,) = parse(body, FEED_URL).items
    assert entry.title == "Report31m two"


def test_hidden_markup_adds_nothing_to_a_summary() -> None:
    atom = (
        b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>1</id>'
        b'<link href="https://research.example/1"/><summary type="xhtml">'
        b'<div xmlns="http://www.w3.org/1999/xhtml"><p>Hello. </p>'
        b"<style>.hidden { display:none }</style><SCRIPT>alert(1)</SCRIPT><p>world</p></div>"
        b"</summary></entry></feed>"
    )
    assert parse(atom, FEED_URL).items[0].summary == "Hello. world"
    body = rss(item(1, extra="<description><p>Hello. </p><script>alert(1)</script>w</description>"))
    assert parse(body, FEED_URL).items[0].summary == "Hello. w"


def test_a_field_of_another_vocabulary_is_not_the_entrys_own() -> None:
    body = (
        b'<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><item>'
        b"<media:title>Cover photo</media:title><media:description>A photo</media:description>"
        b"<title>Story headline</title><link>https://vendor.example/1</link>"
        b"<description>The story.</description></item></channel></rss>"
    )
    (entry,) = parse(body, FEED_URL).items
    assert (entry.title, entry.summary) == ("Story headline", "The story.")


@pytest.mark.parametrize(
    "data",
    [
        (
            b'<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
            b'<rdf:Description rdf:about="x"/></rdf:RDF>'
        ),
        b'<rss xmlns="http://other.example/ns"><channel/></rss>',
        b'<feed xmlns="http://other.example/ns"><entry/></feed>',
    ],
    ids=["rdf-metadata", "rss-elsewhere", "feed-elsewhere"],
)
def test_a_document_of_another_vocabulary_is_not_a_feed(data: bytes) -> None:
    with pytest.raises(FeedError):
        parse(data, FEED_URL)


def test_a_relative_link_is_resolved_against_where_the_feed_came_from() -> None:
    body = rss(item(1, link="story"))
    (entry,) = parse(body, "https://news.example/blog/rss").items
    assert entry.link == "https://news.example/blog/story"


def test_many_children_in_one_long_namespace_are_passed_over_quickly() -> None:
    # Reading each child's tag would cost the length of the namespace each time.
    namespace = "http://x.example/" + "a" * 1_000_000
    children = "<p:a/>" * 300_000
    body = (
        f'<rss version="2.0" xmlns:p="{namespace}"><channel><item>'
        f"<link>https://vendor.example/1</link><description>d{children}</description>"
        f"{children}</item></channel></rss>"
    ).encode()
    assert len(body) < 5 * 1024 * 1024
    started = time.monotonic()
    (entry,) = parse(body, FEED_URL).items
    assert time.monotonic() - started < 2.0
    assert (entry.link, entry.summary) == ("https://vendor.example/1", "d")


def atom(entry: str, attributes: str = "") -> bytes:
    return (
        f'<feed xmlns="http://www.w3.org/2005/Atom" {attributes}><entry><id>1</id>'
        f"{entry}</entry></feed>"
    ).encode()


def test_a_plain_text_atom_summary_is_kept_as_written() -> None:
    link = '<link href="https://research.example/1"/>'
    plain = "The example uses &lt;script&gt; tags in a document."
    for attribute in ("", ' type="text"'):
        (entry,) = parse(atom(f"{link}<summary{attribute}>{plain}</summary>"), FEED_URL).items
        assert entry.summary == "The example uses <script> tags in a document."
    (entry,) = parse(atom(f'{link}<summary type="html">{plain}</summary>'), FEED_URL).items
    assert entry.summary == "The example uses"
    (entry,) = parse(atom(f'{link}<content type="image/png">aGVsbG8=</content>'), FEED_URL).items
    assert entry.summary is None


def test_an_atom_link_is_resolved_against_its_xml_base() -> None:
    feed_url = "https://example.org/feeds/atom.xml"
    (entry,) = parse(atom('<link href="story"/>', 'xml:base="../articles/"'), feed_url).items
    assert entry.link == "https://example.org/articles/story"
    nested = (
        b'<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://cdn.example/a/">'
        b'<entry xml:base="b/"><id>1</id><link xml:base="c/" href="story"/></entry></feed>'
    )
    assert parse(nested, feed_url).items[0].link == "https://cdn.example/a/b/c/story"
    absolute = atom('<link href="https://research.example/1"/>', 'xml:base="../articles/"')
    assert parse(absolute, feed_url).items[0].link == "https://research.example/1"
    for bad in ("javascript:alert(1)//", "https://exam&#9;ple.org/", "ftp://x.example/"):
        parsed = parse(atom('<link href="story"/>', f'xml:base="{bad}"'), feed_url)
        assert (parsed.items, parsed.left_out) == ([], 1), bad


def test_a_link_with_whitespace_inside_is_left_out() -> None:
    body = rss(
        item(1, link="https://exam&#9;ple.org/story")
        + item(2, link="https://vendor.example/a&#10;b")
        + item(3, link="  https://vendor.example/3\n  ")
    )
    parsed = parse(body, FEED_URL)
    assert [entry.link for entry in parsed.items] == ["https://vendor.example/3"]
    assert parsed.left_out == 2


def test_an_empty_xml_base_changes_nothing() -> None:
    feed_url = "https://example.org/feeds/atom.xml"
    for href, expected in (
        ("https://research.example/1", "https://research.example/1"),
        ("story", "https://example.org/feeds/story"),
    ):
        parsed = parse(atom(f'<link href="{href}"/>', 'xml:base=""'), feed_url)
        assert [entry.link for entry in parsed.items] == [expected]


def test_an_atom_entry_takes_the_first_alternate_that_is_fetched() -> None:
    links = (
        '<link type="application/pdf" href="ftp://research.example/1.pdf"/>'
        '<link rel="alternate" type="text/html" href="https://research.example/1"/>'
        '<link rel="alternate" href="https://research.example/1/amp"/>'
    )
    parsed = parse(atom(links), FEED_URL)
    assert ([entry.link for entry in parsed.items], parsed.left_out) == (
        ["https://research.example/1"],
        0,
    )


@pytest.mark.parametrize(
    ("kind", "expected"),
    [
        ("text/html; charset=UTF-8", "Release notes"),
        ("TEXT/HTML", "Release notes"),
        ("text/markdown", "<p>Release notes</p>"),
        ("application/pdf", None),
    ],
)
def test_atom_content_is_read_as_its_media_type_says(kind: str, expected: str | None) -> None:
    entry = (
        '<link href="https://research.example/1"/>'
        f'<content type="{kind}">&lt;p&gt;Release notes&lt;/p&gt;</content>'
    )
    assert parse(atom(entry), FEED_URL).items[0].summary == expected


def test_a_summary_keeps_its_words_apart_where_a_block_ends() -> None:
    html = (
        "<p>First paragraph.</p><p>Next line<br>Last <b>bo</b>ld.</p><ul><li>a</li><li>b</li></ul>"
    )
    escaped = html.replace("<", "&lt;").replace(">", "&gt;")
    (entry,) = parse(rss(item(1, extra=f"<description>{escaped}</description>")), FEED_URL).items
    assert entry.summary == "First paragraph. Next line Last bold. a b"


def test_much_hidden_markup_in_a_summary_is_read_quickly() -> None:
    hidden = ("&lt;script&gt;&lt;/script&gt;" + "x" * 7) * 5000
    body = rss("".join(item(n, extra=f"<description>{hidden}</description>") for n in range(20)))
    assert len(body) < 5 * 1024 * 1024
    started = time.monotonic()
    parsed = parse(body, FEED_URL)
    assert time.monotonic() - started < 2.0
    assert parsed.items[0].summary == "x" * 2000
