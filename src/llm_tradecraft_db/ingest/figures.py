"""Finding the image references of a confirmed text, and turning what they
lead to into a plain picture of our own making (design 6.10).

Everything here handles attacker-controlled input: the references come
from the report, and the bytes from wherever the references point. Runs
only in a job's child process.
"""

import base64
import binascii
import hashlib
import io
import re
import warnings
from dataclasses import dataclass
from enum import StrEnum

from llm_tradecraft_db.ingest import text as text_rules

MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_DECODED_PIXELS = 50_000_000
MAX_SIDE = 4096
# Below this on either side an image is an icon or a spacer, not evidence.
SMALL_SIDE = 64
MAX_CAPTION = 1000
PNG = "image/png"
WEBP = "image/webp"
# What a figure is kept and served as: a lossless WebP, which is about half
# the PNG of the same pixels.
STORED = WEBP
# What a stored copy may be: rows from before the WebP have a PNG.
STORED_TYPES = {WEBP: "WEBP", PNG: "PNG"}

# What Pillow is allowed to try. Fewer decoders, less to go wrong.
_FORMATS = {
    "PNG": PNG,
    "JPEG": "image/jpeg",
    "GIF": "image/gif",
    "WEBP": WEBP,
    "BMP": "image/bmp",
}

# A fence may sit inside a block quote.
_FENCE = re.compile(r"(?: {0,3}> ?)* {0,3}(`{3,}|~{3,})")
_ESCAPED = re.compile(r"\\([!-/:-@\[-`{-~])")
_DATA = re.compile(r"data:image/[a-z0-9.+-]+;base64,([A-Za-z0-9+/]*={0,2})", re.IGNORECASE)


class ReferenceKind(StrEnum):
    URL = "url"
    PDF = "pdf"
    DATA = "data"
    OTHER = "other"


@dataclass(frozen=True)
class Reference:
    # The line of the text the reference is on, counted from 1.
    line: int
    caption: str | None
    target: str
    kind: ReferenceKind


class Unusable(Exception):
    """What a reference led to cannot be a figure. `reason` is a fixed word."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class Normalized:
    # The picture as it is stored, of the type `STORED`.
    data: bytes
    width: int
    height: int
    # The media type of what was decoded.
    mime_type: str
    small: bool


def _outside_code_spans(line: str) -> str:
    """The line with every code span replaced by a space."""
    out: list[str] = []
    position = 0
    # Run lengths with no closing run further on; none will appear later.
    unclosed: set[int] = set()
    while position < len(line):
        character = line[position]
        if character == "\\" and position + 1 < len(line):
            out.append(line[position : position + 2])
            position += 2
            continue
        if character != "`":
            out.append(character)
            position += 1
            continue
        end = position
        while end < len(line) and line[end] == "`":
            end += 1
        length = end - position
        # A span ends at the next run of exactly as many backticks.
        closing = None
        if length not in unclosed:
            closing = re.compile(rf"(?<!`)`{{{length}}}(?!`)").search(line, end)
        if closing is None:
            unclosed.add(length)
            out.append(line[position:end])
            position = end
        else:
            out.append(" ")
            position = closing.end()
    return "".join(out)


def _kind(target: str) -> ReferenceKind:
    lowered = target.lower()
    if lowered.startswith(("http://", "https://")):
        return ReferenceKind.URL
    if lowered.startswith("pdf-figure:"):
        return ReferenceKind.PDF
    if lowered.startswith("data:"):
        return ReferenceKind.DATA
    return ReferenceKind.OTHER


def discover(markdown: str) -> list[Reference]:
    """Every image reference of the text, in order, outside fenced code
    blocks and code spans."""
    found: list[Reference] = []
    fence: str | None = None
    for number, line in enumerate(text_rules.lines(markdown), start=1):
        marker = _FENCE.match(line)
        if fence is not None:
            if (
                marker
                and marker[1][0] == fence[0]
                and len(marker[1]) >= len(fence)
                and not line[marker.end() :].strip()
            ):
                fence = None
            continue
        # A backtick fence cannot have a backtick after it on its line.
        if marker and not (marker[1][0] == "`" and "`" in line[marker.end() :]):
            fence = marker[1]
            continue
        for match in text_rules.IMAGE_REFERENCE.finditer(_outside_code_spans(line)):
            caption = _ESCAPED.sub(r"\1", match[1]).strip()[:MAX_CAPTION] or None
            target = match[2][1:-1] if match[2].startswith("<") else match[2]
            found.append(Reference(number, caption, target, _kind(target)))
    return found


def decode_data_reference(target: str) -> bytes:
    """The bytes of a base64 `data:image/...` address, or Unusable."""
    match = _DATA.fullmatch(target)
    if match is None:
        raise Unusable("invalid_reference")
    if len(match[1]) // 4 * 3 > MAX_IMAGE_BYTES + 2:
        raise Unusable("too_large")
    try:
        data = base64.b64decode(match[1], validate=True)
    except binascii.Error:
        raise Unusable("invalid_reference") from None
    if len(data) > MAX_IMAGE_BYTES:
        raise Unusable("too_large")
    return data


def _encode(image) -> bytes:
    from PIL import Image

    # Onto a new image, so nothing the source carried (text chunks, EXIF,
    # a colour profile) is written out.
    clean = Image.new(image.mode, image.size)
    clean.paste(image)
    out = io.BytesIO()
    # Lossless, and exact: the pixels that come back are the ones that went
    # in, those under full transparency too.
    clean.save(out, format="WEBP", lossless=True, exact=True)
    return out.getvalue()


def recode(stored: bytes) -> bytes:
    """A copy of ours that was kept as a PNG, as copies are kept now.

    The pixels are compared after the change, since the PNG is deleted once
    this is stored in its place. Raises Unusable when they are not the same,
    or when the bytes are not a PNG of ours.
    """
    from PIL import Image

    try:
        image = Image.open(io.BytesIO(stored), formats=["PNG"])
        image.load()
    except Exception:  # noqa: BLE001  (whatever a decoder raises on bad input)
        raise Unusable("not_an_image") from None
    if image.mode not in ("RGB", "RGBA"):
        raise Unusable("not_an_image")
    data = _encode(image)
    with Image.open(io.BytesIO(data), formats=["WEBP"]) as back:
        # An alpha channel that hides nothing is not written.
        same = back.size == image.size and back.convert(image.mode).tobytes() == image.tobytes()
    if not same:
        raise Unusable("not_lossless")
    return data


def encode_rendering(image) -> Normalized:
    """A page region our own renderer produced, as it is stored."""
    image = image.convert("RGB")
    return Normalized(
        data=_encode(image),
        width=image.width,
        height=image.height,
        mime_type=STORED,
        small=min(image.size) < SMALL_SIDE,
    )


def normalize(data: bytes) -> Normalized:
    """Decode an image and re-encode it as an RGB or RGBA picture, or raise Unusable.

    The first frame of an animation is used. The size is checked before
    any pixel is decoded.
    """
    from PIL import Image, ImageOps

    try:
        with warnings.catch_warnings():
            # Pillow's own size warning; the limit below is stricter.
            warnings.simplefilter("ignore", Image.DecompressionBombWarning)
            image = Image.open(io.BytesIO(data), formats=list(_FORMATS))
            if image.width * image.height > MAX_DECODED_PIXELS:
                raise Unusable("too_large")
            mime_type = _FORMATS[image.format]
            image.load()
            image = ImageOps.exif_transpose(image)
            alpha = image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info
            image = image.convert("RGBA" if alpha else "RGB")
    except Image.DecompressionBombError:
        raise Unusable("too_large") from None
    except Unusable:
        raise
    except Exception:  # noqa: BLE001  (whatever a decoder raises on bad input)
        raise Unusable("not_an_image") from None
    small = min(image.size) < SMALL_SIDE
    if max(image.size) > MAX_SIDE:
        image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    return Normalized(
        data=_encode(image),
        width=image.width,
        height=image.height,
        mime_type=mime_type,
        small=small,
    )


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
