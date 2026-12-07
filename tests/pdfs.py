"""Small PDFs built by hand, so the tests need no PDF-writing library."""


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def make_pdf(pages: list[list[tuple[str, int, str]]]) -> bytes:
    """A PDF whose pages each hold lines of `(font, size, text)`, top down.

    The font is "body", "bold" or "mono". A page with no lines has no text
    layer, like a scan.
    """
    fonts = {"body": "Helvetica", "bold": "Helvetica-Bold", "mono": "Courier"}
    objects: list[bytes] = [b"", b""]  # the catalog and the page tree, filled in below
    for name in fonts.values():
        objects.append(f"<< /Type /Font /Subtype /Type1 /BaseFont /{name} >>".encode())
    resources = (
        "<< /Font << "
        + " ".join(f"/{key} {number} 0 R" for number, key in enumerate(fonts, start=3))
        + " >> >>"
    )
    kids = []
    for lines in pages:
        y, content = 740, []
        for font, size, text in lines:
            content.append(f"BT /{font} {size} Tf 72 {y} Td ({_escape(text)}) Tj ET")
            y -= round(size * 2.2)
        stream = "\n".join(content).encode("latin-1")
        objects.append(b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream))
        objects.append(
            (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                f"/Resources {resources} /Contents {len(objects)} 0 R >>"
            ).encode()
        )
        kids.append(f"{len(objects)} 0 R")
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    start = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    for offset in offsets:
        out += b"%010d 00000 n \n" % offset
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objects) + 1,
        start,
    )
    return bytes(out)


REPORT = make_pdf(
    [
        [
            ("bold", 24, "Quiet Typhoon Intrusion Report"),
            ("body", 11, "The actor staged files in C:\\Windows\\Temp\\tmp_stage and called"),
            ("body", 11, "back to update-check[.]example over HTTPS."),
            ("bold", 16, "Persistence"),
            ("body", 11, "A scheduled task ran the loader at every logon."),
            ("mono", 10, 'schtasks /create /tn "Updater" /tr C:\\Users\\Public\\u.exe /sc onlogon'),
        ],
        [("body", 11, "Indicators are listed on the vendor's site.")],
    ]
)
