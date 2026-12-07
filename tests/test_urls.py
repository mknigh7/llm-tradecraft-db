"""`ingest/urls.py:normalize`: one form for the addresses of one page."""

import pytest

from llm_tradecraft_db.ingest.urls import normalize

CASES = [
    (
        "HTTPS://Example.COM:443/Blog/Post/?utm_source=x&b=2&a=1#frag",
        "https://example.com/Blog/Post?a=1&b=2",
    ),
    ("http://example.com:80/", "http://example.com"),
    ("http://example.com:8080/a", "http://example.com:8080/a"),
    (
        "https://example.com/a?fbclid=1&gclid=2&mc_cid=3&mc_eid=4&ref=home&id=7",
        "https://example.com/a?id=7",
    ),
    ("https://example.com/a?UTM_Medium=x&id=7", "https://example.com/a?id=7"),
    ("https://example.com/a?b=2&a=1&a=0", "https://example.com/a?a=0&a=1&b=2"),
    ("https://example.com/a?x=", "https://example.com/a?x="),
    ("https://example.com/A/", "https://example.com/A"),
    ("https://example.com/a%20b", "https://example.com/a%20b"),
    ("https://example.com", "https://example.com"),
    ("not a url", None),
    ("mailto:a@example.com", None),
    ("ftp://example.com/a", None),
    ("", None),
    (None, None),
]


@pytest.mark.parametrize(("url", "expected"), CASES)
def test_normalize(url: str | None, expected: str | None) -> None:
    assert normalize(url) == expected


@pytest.mark.parametrize("url", [url for url, _ in CASES])
def test_normalizing_twice_changes_nothing(url: str | None) -> None:
    once = normalize(url)
    assert normalize(once) == once


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com:99999/a",
        "https://[::1/a",
        "https://exa mple.com/a",
        "https://example.com/a\nb",
        "https://user:pw@example.com/a",
        "https:///a",
        "https://" + "a" * 70 + ".example/",
        "https://example.com:bad/post",
        "https://example.com/\ud800",
        "https://example.com/?q=\ud800",
        123,
    ],
)
def test_what_cannot_be_parsed_is_none_and_never_an_error(url: object) -> None:
    assert normalize(url) is None


def test_a_page_and_its_address_as_fetched_normalize_alike() -> None:
    # The fetch function writes a final URL with the path percent-encoded.
    assert normalize("https://example.com/café?q=a b") is None  # whitespace
    assert normalize("https://example.com/café") == normalize("https://example.com/caf%C3%A9")


def test_the_case_of_a_percent_escape_is_no_difference() -> None:
    assert normalize("https://example.com/caf%c3%a9?q=%2f") == "https://example.com/caf%C3%A9?q=%2F"
