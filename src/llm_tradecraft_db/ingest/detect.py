"""What kind of document some bytes are, and how to decode them (design 6.10)."""

import codecs
import re
from email.message import Message
from enum import StrEnum


class DocumentType(StrEnum):
    HTML = "text/html"
    PDF = "application/pdf"
    TEXT = "text/plain"
    MARKDOWN = "text/markdown"


_BOMS = (
    (codecs.BOM_UTF8, "utf-8-sig"),
    (codecs.BOM_UTF32_LE, "utf-32"),
    (codecs.BOM_UTF32_BE, "utf-32"),
    (codecs.BOM_UTF16_LE, "utf-16"),
    (codecs.BOM_UTF16_BE, "utf-16"),
)
_HTML_START = re.compile(rb"<\s*(!doctype\s+html|html|head|body)\b", re.IGNORECASE)
_META_CHARSET = re.compile(
    rb"""<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_.:-]+)""", re.IGNORECASE
)
_SNIFF_BYTES = 4096


def parse_content_type(header: str | None) -> tuple[str | None, str | None]:
    """The media type and character set of a Content-Type header, lower case."""
    if not header:
        return None, None
    message = Message()
    message["Content-Type"] = header
    try:
        charset = message.get_param("charset")
        return message.get_content_type().lower(), str(charset).lower() if charset else None
    except Exception:  # noqa: BLE001  (a malformed header says nothing)
        return None, None


def _bom_encoding(data: bytes) -> str | None:
    return next((name for bom, name in _BOMS if data.startswith(bom)), None)


def detect(data: bytes, declared_type: str | None, filename: str | None) -> DocumentType | None:
    """Decide the type from the content; None means it is not a supported one.

    The declared type and the file name only choose between kinds of text,
    which the bytes cannot tell apart.
    """
    head = data[:_SNIFF_BYTES]
    if b"%PDF-" in head[:1024]:
        return DocumentType.PDF
    if _bom_encoding(data) is None and b"\x00" in head:
        return None  # binary of some other kind
    extension = (filename or "").rpartition(".")[2].lower() if "." in (filename or "") else ""
    if _HTML_START.search(head) or declared_type == "text/html" or extension in ("html", "htm"):
        return DocumentType.HTML
    if declared_type == "text/markdown" or extension in ("md", "markdown"):
        return DocumentType.MARKDOWN
    return DocumentType.TEXT


def decode(data: bytes, declared_charset: str | None, html: bool = False) -> str:
    """Decode text: a byte order mark decides, then the declared character
    set, then the one an HTML document names, then UTF-8. Never fails."""
    candidates = [_bom_encoding(data), declared_charset]
    if html and (match := _META_CHARSET.search(data[:_SNIFF_BYTES])):
        candidates.append(match.group(1).decode("ascii", "replace"))
    for name in candidates:
        if not name:
            continue
        try:
            return data.decode(name, errors="replace")
        except LookupError:
            continue  # an unknown name is treated as UTF-8
    return data.decode("utf-8", errors="replace")
