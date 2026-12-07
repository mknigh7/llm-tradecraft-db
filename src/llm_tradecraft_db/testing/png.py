"""Small real PNG files, made with the standard library alone.

A browser must be able to show the seeded figures, so they are complete
PNGs: 8-bit RGB, not interlaced. Each is a pattern of blocks in two colours
that get lighter towards the bottom, inside a dark border, so that a
picture shown at the wrong size or cut off is easy to see.
"""

import struct
import zlib

SIGNATURE = b"\x89PNG\r\n\x1a\n"
BLOCK = 40
BORDER = 6

# Two colours for the blocks and one for the border, per palette.
PALETTES = (
    ((38, 70, 83), (42, 157, 143), (20, 33, 61)),
    ((231, 111, 81), (244, 162, 97), (61, 20, 20)),
    ((69, 123, 157), (168, 218, 220), (29, 53, 87)),
    ((106, 76, 147), (197, 164, 226), (36, 20, 61)),
    ((88, 129, 87), (163, 177, 138), (52, 78, 65)),
    ((141, 153, 174), (237, 242, 244), (43, 45, 66)),
)


def _chunk(kind: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + kind
        + data
        + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    )


def _lighter(colour: tuple[int, int, int], share: float) -> bytes:
    return bytes(round(value + (255 - value) * share) for value in colour)


def make_png(width: int, height: int, palette: int = 0) -> bytes:
    """A PNG of that size. The same arguments always give the same bytes."""
    if width < 1 or height < 1:
        raise ValueError("a picture has at least one pixel")
    first, second, edge = PALETTES[palette % len(PALETTES)]
    edge_pixel = bytes(edge)
    border_row = b"\x00" + edge_pixel * width
    rows: list[bytes] = []
    for band in range(0, height, BLOCK):
        share = 0.5 * band / height
        colours = (_lighter(first, share), _lighter(second, share))
        if (band // BLOCK) % 2:
            colours = colours[::-1]
        row = bytearray()
        for start in range(0, width, BLOCK):
            row += colours[(start // BLOCK) % 2] * min(BLOCK, width - start)
        # The border at the left and right.
        side = min(BORDER, width)
        row[: side * 3] = edge_pixel * side
        row[len(row) - side * 3 :] = edge_pixel * side
        line = b"\x00" + bytes(row)
        for y in range(band, min(band + BLOCK, height)):
            rows.append(border_row if y < BORDER or y >= height - BORDER else line)
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        SIGNATURE
        + _chunk(b"IHDR", header)
        + _chunk(b"IDAT", zlib.compress(b"".join(rows), 9))
        + _chunk(b"IEND", b"")
    )
