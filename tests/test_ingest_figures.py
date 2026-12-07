"""Figure discovery, normalization, and the capture job (design 6.10)."""

import base64
import io
import time
from datetime import timedelta

import pytest
from pdfs import REPORT
from PIL import Image
from PIL.PngImagePlugin import PngInfo
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import JobKind, ReportState
from llm_tradecraft_db.db.models import Blob, Figure, Job, Report
from llm_tradecraft_db.ingest import capture, figures
from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.ingest.fetch import Fetched
from llm_tradecraft_db.ingest.figures import Reference, ReferenceKind, Unusable
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater, error_text
from llm_tradecraft_db.jobs.registry import HANDLERS
from llm_tradecraft_db.jobs.worker import Worker, run_claim
from llm_tradecraft_db.storage.blobs import PostgresBlobStore

MARKER = "marker-that-must-not-be-logged"


def image_bytes(
    size: tuple[int, int] = (200, 100), colour="red", kind: str = "PNG", mode: str = "RGB", **save
) -> bytes:
    out = io.BytesIO()
    Image.new(mode, size, colour).save(out, format=kind, **save)
    return out.getvalue()


def data_address(data: bytes, kind: str = "png") -> str:
    return f"data:image/{kind};base64,{base64.b64encode(data).decode()}"


# Discovery


def test_references_are_found_in_order_with_their_lines_and_captions() -> None:
    lines = [
        "# Title",
        "![Process \\[tree\\]](https://vendor.example/a.png)",
        "Text ![](pdf-figure:2:72.0,100.5,300.0,400.0) and ![two](data:image/png;base64,AAAA).",
        '![titled](https://vendor.example/b.png "A title")',
        "![local](images/c.png)",
        "![paren](https://vendor.example/chart(1).png) ![angle](<https://vendor.example/d.png>)",
    ]
    markdown = "\n".join(lines)
    assert figures.discover(markdown) == [
        Reference(2, "Process [tree]", "https://vendor.example/a.png", ReferenceKind.URL),
        Reference(3, None, "pdf-figure:2:72.0,100.5,300.0,400.0", ReferenceKind.PDF),
        Reference(3, "two", "data:image/png;base64,AAAA", ReferenceKind.DATA),
        Reference(4, "titled", "https://vendor.example/b.png", ReferenceKind.URL),
        Reference(5, "local", "images/c.png", ReferenceKind.OTHER),
        Reference(6, "paren", "https://vendor.example/chart(1).png", ReferenceKind.URL),
        Reference(6, "angle", "https://vendor.example/d.png", ReferenceKind.URL),
    ]


def test_references_inside_code_are_not_figures() -> None:
    lines = [
        "```",
        "![in a block](https://vendor.example/1.png)",
        "```",
        "~~~~markdown",
        "```",
        "![still in the block](https://vendor.example/2.png)",
        "~~~~",
        "> ```",
        "> ![quoted block](https://vendor.example/7.png)",
        "> ```",
        "Write `![in a span](https://vendor.example/3.png)` or ``a ` ![x](https://e.example/4.png)``.",
        "An escaped \\![not an image](https://vendor.example/5.png).",
        "A lone ` backtick, then ![kept](https://vendor.example/6.png)",
    ]
    markdown = "\n".join(lines)
    assert [(found.line, found.caption) for found in figures.discover(markdown)] == [(13, "kept")]


def test_unfinished_references_are_scanned_in_linear_time() -> None:
    started = time.monotonic()
    for hostile in ("![" * 500_000, "![](" * 250_000, "![](a " * 150_000, "` `` " * 200_000):
        assert figures.discover(hostile + "](x y)") == []
        assert text_rules.is_empty(hostile) is False
    assert time.monotonic() - started < 10


# Normalization


def test_an_image_becomes_a_webp_of_the_same_pixels_without_its_metadata() -> None:
    text = PngInfo()
    text.add_text("Comment", MARKER)
    made = figures.normalize(image_bytes(pnginfo=text))
    assert (made.width, made.height, made.mime_type, made.small) == (200, 100, "image/png", False)
    assert MARKER.encode() not in made.data
    with Image.open(io.BytesIO(made.data)) as image:
        assert (image.format, image.mode, image.size) == ("WEBP", "RGB", (200, 100))

    # Lossless: every pixel is the one that went in, those that full
    # transparency hides too.
    noise = Image.effect_noise((120, 90), 80).convert("RGBA")
    noise.putalpha(Image.effect_noise((120, 90), 120))
    out = io.BytesIO()
    noise.save(out, format="PNG")
    with Image.open(io.BytesIO(figures.normalize(out.getvalue()).data)) as image:
        assert (image.mode, image.tobytes()) == ("RGBA", noise.tobytes())

    made = figures.normalize(image_bytes(kind="JPEG"))
    assert made.mime_type == "image/jpeg"
    made = figures.normalize(image_bytes(mode="RGBA", colour=(255, 0, 0, 10)))
    with Image.open(io.BytesIO(made.data)) as image:
        assert image.mode == "RGBA"


def test_large_images_are_scaled_and_small_ones_marked() -> None:
    made = figures.normalize(image_bytes((6000, 300)))
    assert (made.width, made.height, made.small) == (4096, 205, False)
    assert figures.normalize(image_bytes((500, 63))).small is True


def test_the_first_frame_of_an_animation_is_used() -> None:
    frames = [Image.new("RGB", (80, 80), colour) for colour in ("red", "blue")]
    out = io.BytesIO()
    frames[0].save(out, format="GIF", save_all=True, append_images=frames[1:])
    made = figures.normalize(out.getvalue())
    with Image.open(io.BytesIO(made.data)) as image:
        assert image.convert("RGB").getpixel((0, 0)) == (255, 0, 0)
        assert getattr(image, "n_frames", 1) == 1


@pytest.mark.parametrize(
    ("data", "reason"),
    [
        (b"<svg xmlns='http://www.w3.org/2000/svg'/>", "not_an_image"),
        (b"", "not_an_image"),
        (image_bytes()[:60], "not_an_image"),
        (image_bytes((10_000, 6_000), kind="GIF"), "too_large"),
    ],
)
def test_what_is_not_a_usable_image_is_refused(data: bytes, reason: str) -> None:
    with pytest.raises(Unusable) as refused:
        figures.normalize(data)
    assert refused.value.reason == reason


def test_a_data_address_is_decoded_strictly() -> None:
    assert figures.decode_data_reference(data_address(b"abc")) == b"abc"
    for target in (
        "data:text/html;base64,AAAA",
        "data:image/png,rawtext",
        "data:image/png;base64,AAA",
        "data:image/png;base64,AA AA",
    ):
        with pytest.raises(Unusable) as refused:
            figures.decode_data_reference(target)
        assert refused.value.reason == "invalid_reference"
    with pytest.raises(Unusable) as refused:
        figures.decode_data_reference("data:image/png;base64," + "A" * (14 * 1024 * 1024))
    assert refused.value.reason == "too_large"


# The capture job


def add_report(
    committed: sessionmaker[Session], markdown: str, data: bytes | None = None, **columns
) -> int:
    """A confirmed report with its capture job queued."""
    with committed() as session:
        if data is not None:
            columns["content_hash"] = PostgresBlobStore(session).put(data, "application/x")
        report = Report(
            filename="report",
            state=ReportState.CAPTURING_FIGURES,
            confirmed_markdown=markdown,
            line_count=markdown.count("\n") + 1,
            **columns,
        )
        report.confirmed_at = func.now()
        session.add(report)
        session.flush()
        queue.enqueue(session, kind=JobKind.FIGURE_CAPTURE, report_id=report.id)
        session.commit()
        return report.id


def run(committed: sessionmaker[Session]) -> None:
    with committed() as session:
        # A job waiting to be retried is due later; make it due now. A day
        # before it was made, so the machine's clock being set back cannot
        # make it wait.
        for job in session.scalars(select(Job).where(Job.state == "queued")):
            job.run_after = job.created_at - timedelta(days=1)
        session.commit()
        claim = queue.claim(session, worker="test", kinds=[JobKind.FIGURE_CAPTURE])
        session.commit()
    run_claim(committed, claim, HANDLERS, Settings())


def load(committed: sessionmaker[Session], report_id: int) -> tuple[Report, Job, list[Figure]]:
    with committed() as session:
        report = session.get(Report, report_id)
        job = session.scalars(
            select(Job).where(Job.report_id == report_id, Job.kind == JobKind.FIGURE_CAPTURE)
        ).one()
        found = session.scalars(
            select(Figure).where(Figure.report_id == report_id).order_by(Figure.ordinal)
        ).all()
        return report, job, found


@pytest.fixture
def web(monkeypatch: pytest.MonkeyPatch):
    """Replace the fetch with one that answers from a table of addresses."""
    pages: dict[str, bytes | Exception] = {}
    calls: list[tuple[str, int, float]] = []

    def fetch(url: str, *, max_bytes: int, total_seconds: float) -> Fetched:
        calls.append((url, max_bytes, total_seconds))
        answer = pages.get(url, PermanentFailure(FailureCode.FETCH_STATUS))
        if isinstance(answer, Exception):
            raise answer
        return Fetched(body=answer, url=url, content_type="image/png", redirects=0)

    monkeypatch.setattr(capture, "fetch", fetch)
    fetch.pages = pages
    fetch.calls = calls
    return fetch


def test_figures_are_captured_in_document_order(committed: sessionmaker[Session], web) -> None:
    first, second, icon = (
        image_bytes(),
        image_bytes(colour="blue", kind="JPEG"),
        image_bytes((32, 32)),
    )
    web.pages.update(
        {
            "https://vendor.example/a.png": first,
            "https://vendor.example/b": second,
            "https://vendor.example/again.png": first,
            "https://vendor.example/icon.png": icon,
            "https://vendor.example/page": b"<html>not an image</html>",
            "https://internal.example/x.png": PermanentFailure(FailureCode.FETCH_BLOCKED),
        }
    )
    inline = image_bytes(colour="green")
    lines = [
        "# Report",
        f"![Process \\[tree\\] {MARKER}](https://vendor.example/a.png)",
        "![](https://vendor.example/page)",
        "![](https://internal.example/x.png)",
        "![](https://vendor.example/missing.png)",
        "![second](https://vendor.example/b)",
        "![same again](https://vendor.example/again.png)",
        "![](https://vendor.example/icon.png)",
        f"![inline]({data_address(inline)})",
        "![](pdf-figure:1:0,0,10,10)",
        "![](images/relative.png)",
    ]
    markdown = "\n".join(lines)
    report_id = add_report(committed, markdown)
    run(committed)
    report, job, found = load(committed, report_id)
    assert (job.state, job.error) == ("succeeded", None)
    assert report.state == ReportState.AWAITING_FIGURE_SELECTION
    assert [
        (figure.ordinal, figure.anchor_line, figure.caption, figure.source_url) for figure in found
    ] == [
        (1, 2, f"Process [tree] {MARKER}", "https://vendor.example/a.png"),
        (2, 6, "second", "https://vendor.example/b"),
        (3, 8, None, "https://vendor.example/icon.png"),
        (4, 9, "inline", None),
    ]
    assert [(figure.relevance, figure.relevance_source) for figure in found] == [
        ("undecided", None),
        ("undecided", None),
        ("irrelevant", "heuristic"),
        ("undecided", None),
    ]
    assert [(figure.width, figure.height) for figure in found] == [
        (200, 100),
        (200, 100),
        (32, 32),
        (200, 100),
    ]
    with committed() as session:
        blobs = PostgresBlobStore(session)
        assert blobs.get(found[0].original_hash) == first
        assert blobs.get(found[1].original_hash) == second
        assert session.get(Blob, found[1].original_hash).mime_type == "image/jpeg"
        copy = session.get(Blob, found[1].image_hash)
        assert copy.mime_type == "image/webp" and bytes(copy.bytes).startswith(b"RIFF")
        # The rendering of a region aside, a copy is never the original's blob.
        assert all(figure.original_hash != figure.image_hash for figure in found)
        assert blobs.get(found[3].original_hash) == inline
        # No job follows: the report waits for the operator.
        assert len(session.scalars(select(Job)).all()) == 1
    assert job.run_metadata == {
        "references": 10,
        "captured": 4,
        "duplicates": 1,
        "skipped": {
            "fetch_blocked": 1,
            "fetch_status": 1,
            "invalid_reference": 1,
            "not_an_image": 1,
            "unsupported_reference": 1,
        },
        "bytes": job.run_metadata["bytes"],
    }
    assert MARKER not in str(job.run_metadata)
    assert all(limit == 10 * 1024 * 1024 and seconds <= 30 for _, limit, seconds in web.calls)


def test_a_text_without_references_goes_straight_to_extraction(
    committed: sessionmaker[Session], web
) -> None:
    report_id = add_report(committed, "# Report\n\n```\n![](https://vendor.example/a.png)\n```\n")
    run(committed)
    report, job, found = load(committed, report_id)
    assert (job.state, report.state, found) == ("succeeded", "enriching", [])
    assert web.calls == []
    with committed() as session:
        following = session.scalars(select(Job).where(Job.kind == JobKind.EXTRACTION)).one()
        assert (following.state, following.report_id) == ("queued", report_id)


def test_references_that_all_fail_still_wait_for_the_operator(
    committed: sessionmaker[Session], web
) -> None:
    report_id = add_report(committed, "![](https://vendor.example/gone.png)")
    run(committed)
    report, job, found = load(committed, report_id)
    assert (job.state, report.state, found) == ("succeeded", "awaiting_figure_selection", [])
    assert job.run_metadata["skipped"] == {"fetch_status": 1}


def test_regions_of_a_pdf_are_rendered(committed: sessionmaker[Session], web) -> None:
    lines = [
        "![Figure 1](pdf-figure:1:60,30,560,130)",
        "![](pdf-figure:2:60.0,30.0,300.0,90.0)",
        "![no such page](pdf-figure:9:60,30,560,130)",
        "![outside](pdf-figure:1:60,30,5600,130)",
        "![backwards](pdf-figure:1:560,30,60,130)",
        "![malformed](pdf-figure:1:60,30,560)",
    ]
    markdown = "\n".join(lines)
    report_id = add_report(committed, markdown, REPORT, mime_type="application/pdf")
    run(committed)
    report, job, found = load(committed, report_id)
    assert (job.state, report.state) == ("succeeded", "awaiting_figure_selection")
    assert [(figure.ordinal, figure.anchor_line, figure.caption) for figure in found] == [
        (1, 1, "Figure 1"),
        (2, 2, None),
    ]
    assert job.run_metadata["skipped"] == {"invalid_reference": 4}
    with committed() as session:
        data = PostgresBlobStore(session).get(found[0].image_hash)
    assert found[0].original_hash == found[0].image_hash and found[0].source_url is None
    with Image.open(io.BytesIO(data)) as image:
        assert (image.format, image.mode) == ("WEBP", "RGB")
        assert image.size == (found[0].width, found[0].height)
        # 500 by 100 points at up to 200 dots per inch, with the title's ink in it.
        assert image.width == pytest.approx(image.height * 5, rel=0.02) and image.width > 500
        assert len(image.getcolors(maxcolors=1 << 20)) > 1


def test_a_region_reference_on_another_kind_of_report_is_skipped(
    committed: sessionmaker[Session], web
) -> None:
    report_id = add_report(
        committed, "![](pdf-figure:1:60,30,560,130)", b"<html></html>", mime_type="text/html"
    )
    run(committed)
    _, job, found = load(committed, report_id)
    assert (job.state, found, job.run_metadata["skipped"]) == (
        "succeeded",
        [],
        {"invalid_reference": 1},
    )


def test_a_transient_failure_retries_and_is_skipped_on_the_last_attempt(
    committed: sessionmaker[Session], web
) -> None:
    web.pages.update(
        {
            "https://vendor.example/a.png": image_bytes(),
            "https://down.example/b.png": RetryLater(FailureCode.FETCH_FAILED),
        }
    )
    report_id = add_report(
        committed, "![](https://vendor.example/a.png)\n![](https://down.example/b.png)"
    )
    for _ in range(capture.MAX_ATTEMPTS - 1):
        run(committed)
        report, job, found = load(committed, report_id)
        assert (job.state, job.error, report.state, found) == (
            "queued",
            error_text(FailureCode.FETCH_FAILED),
            "capturing_figures",
            [],
        )
    run(committed)
    report, job, found = load(committed, report_id)
    assert (job.state, job.error, report.state) == ("succeeded", None, "awaiting_figure_selection")
    assert [figure.ordinal for figure in found] == [1]
    assert job.run_metadata["skipped"] == {"unreachable": 1}


def test_references_beyond_the_limits_are_skipped_and_counted(
    committed: sessionmaker[Session], web, monkeypatch: pytest.MonkeyPatch
) -> None:
    pictures = [image_bytes(colour=(index, 0, 0)) for index in range(4)]
    # The first is a WebP as this service makes it: its copy is the same bytes.
    pictures[0] = figures.normalize(pictures[0]).data
    for index, picture in enumerate(pictures):
        web.pages[f"https://vendor.example/{index}.png"] = picture
    markdown = "\n".join(f"![](https://vendor.example/{index}.png)" for index in range(4))

    monkeypatch.setattr(capture, "MAX_REFERENCES", 3)
    # Room for the first picture, not for a second.
    monkeypatch.setattr(capture, "MAX_KEPT_BYTES", len(pictures[0]) + 1)
    report_id = add_report(committed, markdown)
    run(committed)
    _, job, found = load(committed, report_id)
    assert [figure.ordinal for figure in found] == [1]
    assert job.run_metadata["skipped"] == {"over_budget": 2, "over_limit": 1}
    # An image whose copy is the same bytes is kept, and counted, once.
    assert job.run_metadata["bytes"] == len(pictures[0])

    monkeypatch.setattr(capture, "WORK_SECONDS", 0.0)
    report_id = add_report(committed, markdown)
    run(committed)
    report, job, found = load(committed, report_id)
    assert (report.state, found) == ("awaiting_figure_selection", [])
    assert job.run_metadata["skipped"] == {"not_reached": 3, "over_limit": 1}


def test_a_report_deleted_while_capture_was_queued_ends_quietly(
    committed: sessionmaker[Session], web
) -> None:
    report_id = add_report(committed, "![](https://vendor.example/a.png)")
    with committed() as session:
        claim = queue.claim(session, worker="test", kinds=[JobKind.FIGURE_CAPTURE])
        session.delete(session.get(Report, report_id))
        session.commit()
    run_claim(committed, claim, HANDLERS, Settings())
    with committed() as session:
        assert session.scalars(select(Job)).all() == []
        assert session.scalars(select(Blob)).all() == []


def test_a_real_worker_captures_in_a_child_process(
    database_url: str, committed: sessionmaker[Session], capfd: pytest.CaptureFixture[str]
) -> None:
    inline = image_bytes()
    markdown = (
        f"# {MARKER}\n![{MARKER}]({data_address(inline)})\n![](pdf-figure:1:60,30,560,130)\n"
        "![](data:image/png;base64,AAAA)"
    )
    report_id = add_report(committed, markdown, REPORT, mime_type="application/pdf")
    made = Worker(database_url, Settings(worker_tick_seconds=0.05))
    try:
        assert made.run_once() is True
    finally:
        made.close()
    report, job, found = load(committed, report_id)
    assert (job.state, job.error, report.state) == ("succeeded", None, "awaiting_figure_selection")
    assert [figure.anchor_line for figure in found] == [2, 3]
    assert job.run_metadata["skipped"] == {"not_an_image": 1}
    assert capture.HANDLER.memory_bytes == 4 * 1024**3
    assert MARKER not in str(job.run_metadata)
    assert MARKER not in "".join(capfd.readouterr())
