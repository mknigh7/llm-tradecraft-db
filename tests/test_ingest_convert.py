"""Text rules, type detection, and conversion (design 6.10)."""

import pytest
from pdfs import REPORT, make_pdf

from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.ingest.convert import convert
from llm_tradecraft_db.ingest.detect import DocumentType, decode, detect, parse_content_type
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure

ARTICLE = """<!doctype html>
<html><head><title>Operation Example - Vendor Blog</title>
<meta property="og:site_name" content="Vendor Labs">
<meta property="article:published_time" content="2024-08-26T10:00:00Z">
<base href="https://vendor.example/blog/post/">
</head><body>
<nav><a href="/"><img src="/logo.svg" alt="logo"></a><a href="/about">About us</a></nav>
<article>
<h1>Operation Example</h1>
<p>The actor gained access through a web shell and then moved laterally across the estate
over several weeks, using only tools already present on the hosts it reached.</p>
<h2>Execution</h2>
<p>The following command disabled network level authentication on the compromised server,
which the actor then reached over the remote desktop protocol from an internal address.</p>
<pre><code>reg add "HKLM\\System\\CurrentControlSet\\Control\\Terminal Server" /v UserAuthentication /t REG_DWORD /d 0 /f</code></pre>
<figure><img src="images/tree.png" alt="Process [tree]"><figcaption>Figure 1. Process tree.</figcaption></figure>
<p>Persistence was then established with a scheduled task that ran the loader at logon,
as shown in the next screenshot taken from the affected host during the investigation.</p>
<p><button class="zoom"><img data-src="/cdn/image?id=42" src="data:image/gif;base64,R0lGOD" alt="Task"></button></p>
<p>Finally the actor archived documents with a renamed copy of a common archiving tool and
staged them in a public folder before the data left the network over an encrypted channel.</p>
<p><img src="ftp://files.example/x.png" alt="not fetchable"></p>
</article>
<footer><p>Copyright Vendor.</p><img src="/tracker.gif" alt=""></footer>
<script>document.title = "ignored"</script>
</body></html>
"""


def test_cleaning_leaves_only_newlines_as_line_ends() -> None:
    dirty = "one\r\ntwo\rthree\x0cfour\x0bfive six seven\x85eight\x1cnine\x00ten\x7f\tend"
    cleaned = text_rules.clean(dirty)
    assert cleaned == "one\ntwo\nthree four five six seven eight nineten\tend"
    assert text_rules.lines(cleaned) == cleaned.splitlines()
    text_rules.check(cleaned)


def test_a_line_is_the_text_between_newlines() -> None:
    assert text_rules.lines("a\nb") == ["a", "b"]
    assert text_rules.lines("a\nb\n") == ["a", "b", ""]
    assert text_rules.lines("") == [""]


def test_saved_text_is_checked_not_rewritten() -> None:
    # Decomposed characters, trailing newlines, and tabs are all kept as they are.
    command = "printf 'é'\t# pasted\n\n"
    text_rules.check(command)
    for bad in ("\x0c", " ", "\x00", "\x1b", "\x85", "\r"):
        with pytest.raises(text_rules.TextError) as refused:
            text_rules.check(f"first\nsecond {bad} here\nthird")
        assert refused.value.line == 2


def test_empty_and_oversized_text_is_refused() -> None:
    for empty in (
        "",
        " \n\t\n",
        "![a](https://x.example/a.png)\n\n![](pdf-figure:1:0,0,5,5)",
        "![Figure 1. Process \\[tree\\]](pdf-figure:1:72.0,112.0,372.0,312.0)",
    ):
        assert text_rules.is_empty(empty)
        with pytest.raises(text_rules.TextError):
            text_rules.check(empty)
    with pytest.raises(text_rules.TextError):
        text_rules.check("x\n" * (text_rules.MAX_LINES + 1))
    with pytest.raises(text_rules.TextError):
        text_rules.check("é" * (text_rules.MAX_BYTES // 2 + 1))
    text_rules.check("é" * (text_rules.MAX_BYTES // 2))


@pytest.mark.parametrize(
    ("data", "declared", "filename", "expected"),
    [
        (b"%PDF-1.7\n...", "text/html", "x.html", DocumentType.PDF),
        (b"<!DOCTYPE html><html>", "application/octet-stream", None, DocumentType.HTML),
        (b"  <HTML><body>", None, "page", DocumentType.HTML),
        (b"plain words", "text/html", None, DocumentType.HTML),
        (b"plain words", None, "page.htm", DocumentType.HTML),
        (b"# Title\n\ntext", None, "notes.md", DocumentType.MARKDOWN),
        (b"# Title\n\ntext", "text/markdown", None, DocumentType.MARKDOWN),
        (b"just text", None, "notes.txt", DocumentType.TEXT),
        (b"just text", None, None, DocumentType.TEXT),
        ("utf16 text".encode("utf-16"), None, None, DocumentType.TEXT),
        (b"PK\x03\x04\x00\x00word/document.xml", None, "report.docx", None),
        (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", "text/plain", "x.txt", None),
        (b"\x7fELF\x02\x01\x01\x00", None, "report.pdf", None),
    ],
)
def test_the_type_is_decided_from_the_content(data, declared, filename, expected) -> None:
    assert detect(data, declared, filename) == expected


def test_decoding_follows_the_stated_order() -> None:
    assert decode("café".encode("utf-16"), "latin-1") == "café"
    assert decode(b"\xef\xbb\xbfcaf\xc3\xa9", "latin-1") == "café"
    assert decode(b"caf\xe9", "iso-8859-1") == "café"
    assert decode(b'<meta charset="windows-1252"><p>caf\xe9', None, html=True).endswith("café")
    assert decode(b'<meta charset="windows-1252"><p>caf\xc3\xa9', "utf-8", html=True).endswith(
        "café"
    )
    assert decode(b"caf\xc3\xa9", "no-such-charset") == "café"
    assert decode(b"caf\xe9", None) == "caf�"
    assert parse_content_type("Text/HTML; Charset=UTF-8") == ("text/html", "utf-8")
    assert parse_content_type(None) == (None, None)
    assert parse_content_type(";;;=")[1] is None


def test_html_becomes_markdown_with_its_images_and_metadata() -> None:
    converted = convert(
        DocumentType.HTML, ARTICLE.encode(), charset="utf-8", base_url="https://vendor.example/x"
    )
    markdown = converted.markdown
    assert "# Operation Example" in markdown and "## Execution" in markdown
    assert 'reg add "HKLM\\System\\CurrentControlSet' in markdown
    # Addresses are made absolute against the document's base; the image in
    # a button and the lazy-loaded one keep their place and real address.
    assert "![Process \\[tree\\]](https://vendor.example/blog/post/images/tree.png)" in markdown
    assert "![Task](https://vendor.example/cdn/image?id=42)" in markdown
    assert markdown.index("tree.png") < markdown.index("scheduled task") < markdown.index("id=42")
    # Navigation, the footer, scripts, and what cannot be fetched are gone.
    for absent in ("logo.svg", "tracker.gif", "About us", "ignored", "ftp://", "image.invalid"):
        assert absent not in markdown
    assert "<" not in markdown.replace("<!--", "")
    assert converted.title.startswith("Operation Example")
    assert converted.publisher == "Vendor Labs"
    assert str(converted.published_on) == "2024-08-26"
    assert converted.converter.startswith("trafilatura ")
    assert converted.counts["images_kept"] == 2
    text_rules.check(markdown)


def test_an_uploaded_page_keeps_only_absolute_image_addresses() -> None:
    page = ARTICLE.replace('<base href="https://vendor.example/blog/post/">', "")
    page = page.replace("images/tree.png", "https://cdn.example/tree.png")
    markdown = convert(DocumentType.HTML, page.encode(), charset=None, base_url=None).markdown
    assert "![Process \\[tree\\]](https://cdn.example/tree.png)" in markdown
    assert "id=42" not in markdown


def test_text_is_cleaned_and_otherwise_kept() -> None:
    converted = convert(
        DocumentType.TEXT,
        b"line one\r\nline\x0ctwo\r\n\tcmd /c whoami\r\n",
        charset=None,
        base_url=None,
    )
    assert converted.markdown == "line one\nline two\n\tcmd /c whoami\n"


@pytest.mark.parametrize(
    ("kind", "data", "code"),
    [
        (
            DocumentType.HTML,
            b"<html><body><script>render()</script></body></html>",
            FailureCode.CONVERSION_EMPTY,
        ),
        (DocumentType.HTML, b"", FailureCode.CONVERSION_FAILED),
        (DocumentType.TEXT, b" \n \n", FailureCode.CONVERSION_EMPTY),
        (DocumentType.TEXT, b"x\n" * 50_001, FailureCode.TOO_LARGE),
        (DocumentType.PDF, b"%PDF-1.7", FailureCode.CONVERSION_FAILED),
        (DocumentType.PDF, REPORT[:400], FailureCode.CONVERSION_FAILED),
        # No text layer, as a scan has.
        (DocumentType.PDF, make_pdf([[]]), FailureCode.CONVERSION_EMPTY),
    ],
)
def test_conversion_failures_have_fixed_codes(kind, data, code) -> None:
    with pytest.raises(PermanentFailure, match=f"^{code.value}$"):
        convert(kind, data, charset=None, base_url=None)


def test_a_pdf_becomes_markdown_with_its_text_as_printed() -> None:
    converted = convert(DocumentType.PDF, REPORT, charset=None, base_url=None)
    assert converted.converter.startswith("reportpdf ")
    assert converted.title == "Quiet Typhoon Intrusion Report"
    assert (converted.publisher, converted.published_on) == (None, None)
    assert converted.counts["pages"] == 2
    assert converted.markdown.split("\n") == [
        "# Quiet Typhoon Intrusion Report",
        "",
        # One line for the paragraph, with nothing escaped: this text is
        # cited by line and quoted.
        (
            "The actor staged files in C:\\Windows\\Temp\\tmp_stage and called back to "
            "update-check[.]example over HTTPS."
        ),
        "",
        "## Persistence",
        "",
        "A scheduled task ran the loader at every logon.",
        "",
        "```",
        'schtasks /create /tn "Updater" /tr C:\\Users\\Public\\u.exe /sc onlogon',
        "```",
        "",
        "Indicators are listed on the vendor\u2019s site.",
        "",
    ]


def test_a_pdf_over_the_page_limit_is_too_large(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("llm_tradecraft_db.ingest.convert.MAX_PDF_PAGES", 1)
    with pytest.raises(PermanentFailure, match="^too_large$"):
        convert(DocumentType.PDF, REPORT, charset=None, base_url=None)
