"""Documents to Markdown (design 6.10). Runs only in a job's child process.

The input is attacker-controlled. Nothing here makes a request: the HTML
converter is handed a parsed document, never an address.
"""

import importlib.metadata
import re
from dataclasses import dataclass, field
from datetime import date
from urllib.parse import urljoin, urlsplit

from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.ingest.detect import DocumentType, decode
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure

# Where a lazy-loading page keeps an image's real address.
_LAZY_ATTRIBUTES = ("data-src", "data-lazy-src", "data-original")
# Elements that wrap an image for script or styling. The converter drops an
# image inside one, so the image takes the wrapper's place.
_IMAGE_WRAPPERS = frozenset({"button", "picture", "span", "noscript"})
# The converter keeps an image only if its address looks like an image
# file, so each one is given a stand-in address and gets its own back after.
_STAND_IN = "https://image.invalid/{index:06d}.png"
_STAND_IN_ADDRESS = re.compile(r"https://image\.invalid/(\d{6})\.png")
_MAX_TITLE = 500
MAX_PDF_PAGES = 500
# What the PDF converter counts that is worth keeping on the job.
_PDF_COUNTS = (
    "pages",
    "pages_without_text",
    "pages_skipped",
    "characters_unmapped",
    "headings",
    "code_blocks",
    "tables",
    "figures",
)
_MAX_PUBLISHER = 200


@dataclass
class Converted:
    markdown: str
    converter: str
    title: str | None = None
    publisher: str | None = None
    published_on: date | None = None
    counts: dict[str, int] = field(default_factory=dict)


def _version(package: str) -> str:
    try:
        return f"{package} {importlib.metadata.version(package)}"
    except importlib.metadata.PackageNotFoundError:
        return package


def _image_address(image) -> str | None:
    for attribute in _LAZY_ATTRIBUTES:
        if value := (image.get(attribute) or "").strip():
            return value
    source = (image.get("src") or "").strip()
    candidates = image.get("data-srcset") or image.get("srcset")
    if (not source or source.startswith("data:")) and candidates:
        # The last candidate is conventionally the largest.
        last = candidates.split(",")[-1].split()
        return last[0] if last else None
    return source or None


def _absolute(address: str, base: str | None) -> str | None:
    """The address as an absolute http(s) or data address, or None."""
    if address.startswith("data:"):
        return address
    try:
        joined = urljoin(base, address) if base else address
        scheme = urlsplit(joined).scheme.lower()
    except ValueError:
        return None
    return joined if scheme in ("http", "https") else None


def _prepare_images(tree, base_url: str | None) -> list[str]:
    """Make every image one the converter keeps; returns their real addresses.

    An uploaded file has no address of its own, so only its absolute image
    addresses survive.
    """
    for element in tree.iter("base"):
        if href := (element.get("href") or "").strip():
            base_url = urljoin(base_url, href) if base_url else href
            break
    addresses: list[str] = []
    for image in list(tree.iter("img")):
        address = _image_address(image)
        absolute = _absolute(address, base_url) if address else None
        parent = image.getparent()
        if absolute is None or parent is None:
            if parent is not None:
                parent.remove(image)
            continue
        image.set("src", _STAND_IN.format(index=len(addresses)))
        addresses.append(absolute)
        for attribute in ("srcset", "data-srcset", "loading", *_LAZY_ATTRIBUTES):
            image.attrib.pop(attribute, None)
        while parent is not None and parent.tag in _IMAGE_WRAPPERS:
            above = parent.getparent()
            if above is None:
                break
            image.tail = parent.tail
            above.replace(parent, image)
            parent = above
    return addresses


def _reference_address(address: str) -> str:
    # Inside a Markdown reference, these would end it early or split it.
    return address.replace(" ", "%20").replace("(", "%28").replace(")", "%29")


def _parse_date(value: str | None) -> date | None:
    try:
        return date.fromisoformat(value[:10]) if value else None
    except ValueError:
        return None


def _short(value: str | None, limit: int) -> str | None:
    value = text_rules.clean(value or "").replace("\n", " ").strip()
    return value[:limit] or None


def convert_html(data: bytes, charset: str | None, base_url: str | None) -> Converted:
    import lxml.html
    import trafilatura

    try:
        tree = lxml.html.fromstring(decode(data, charset, html=True))
    except ValueError, lxml.etree.LxmlError:
        raise PermanentFailure(FailureCode.CONVERSION_FAILED) from None
    metadata = trafilatura.extract_metadata(tree)
    addresses = _prepare_images(tree, base_url)
    markdown = trafilatura.extract(
        tree,
        output_format="markdown",
        include_images=True,
        include_links=True,
        include_tables=True,
        include_formatting=True,
        include_comments=False,
    )

    kept = 0

    def restore(match: re.Match[str]) -> str:
        nonlocal kept
        index = int(match.group(1))
        if index >= len(addresses):
            return ""
        kept += 1
        return _reference_address(addresses[index])

    # Wherever the converter put a stand-in, and however it wrote the
    # reference around it, the real address goes back in its place.
    markdown = _STAND_IN_ADDRESS.sub(restore, markdown or "")
    return Converted(
        markdown=markdown,
        converter=_version("trafilatura"),
        title=_short(getattr(metadata, "title", None), _MAX_TITLE),
        publisher=_short(getattr(metadata, "sitename", None), _MAX_PUBLISHER),
        published_on=_parse_date(getattr(metadata, "date", None)),
        counts={"images_in_document": len(addresses), "images_kept": kept},
    )


def convert_text(data: bytes, charset: str | None, base_url: str | None) -> Converted:
    return Converted(markdown=decode(data, charset), converter="none")


def convert_pdf(data: bytes, charset: str | None, base_url: str | None) -> Converted:
    """Markdown with a `pdf-figure:` reference line for each figure region.

    A scanned PDF has no text, so it comes out as figure references only and
    fails the empty check in `convert`.
    """
    import reportpdf

    try:
        document = reportpdf.convert(data, max_pages=MAX_PDF_PAGES)
        # Prose as printed: the text is cited by line and quoted, so a path
        # or a defanged address must not gain Markdown escapes.
        markdown = document.markdown(escape="structure")
    except reportpdf.LimitExceeded:
        raise PermanentFailure(FailureCode.TOO_LARGE) from None
    except reportpdf.Error:
        # Not a PDF after all, encrypted, or too damaged to read.
        raise PermanentFailure(FailureCode.CONVERSION_FAILED) from None
    # The file's own title field is often a file name; the first top-level
    # heading is what the report prints as its title.
    title = next(
        (block.text for block in document.blocks if block.kind == "heading" and block.level == 1),
        document.metadata.title,
    )
    return Converted(
        markdown=markdown,
        converter=_version("reportpdf"),
        title=_short(title, _MAX_TITLE),
        counts={name: document.counts.get(name, 0) for name in _PDF_COUNTS},
    )


def convert(
    kind: DocumentType, data: bytes, *, charset: str | None, base_url: str | None
) -> Converted:
    """Convert a document and apply the text rules to the result.

    Raises a permanent failure if the type has no converter, the converter
    fails, or the text is empty or too large.
    """
    converter = CONVERTERS.get(kind)
    if converter is None:
        raise PermanentFailure(FailureCode.UNSUPPORTED_TYPE)
    converted = converter(data, charset, base_url)
    converted.markdown = text_rules.clean(converted.markdown)
    if text_rules.is_empty(converted.markdown):
        raise PermanentFailure(FailureCode.CONVERSION_EMPTY)
    try:
        text_rules.check(converted.markdown)
    except text_rules.TextError:
        raise PermanentFailure(FailureCode.TOO_LARGE) from None
    return converted


CONVERTERS = {
    DocumentType.HTML: convert_html,
    DocumentType.PDF: convert_pdf,
    DocumentType.TEXT: convert_text,
    DocumentType.MARKDOWN: convert_text,
}
