import hashlib

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.models import Figure, Report
from llm_tradecraft_db.storage.blobs import (
    BlobCorrupt,
    BlobNotFound,
    BlobTooLarge,
    PostgresBlobStore,
)

PDF = b"%PDF-1.7 not really a pdf"


def blob_count(session: Session) -> int:
    return session.scalar(text("SELECT count(*) FROM blob"))


def test_put_is_content_addressed_and_idempotent(session: Session) -> None:
    store = PostgresBlobStore(session)
    first = store.put(PDF, "application/pdf")
    second = store.put(PDF, "application/pdf")
    assert first == second == hashlib.sha256(PDF).hexdigest()
    assert blob_count(session) == 1
    assert store.exists(first)
    assert store.get(first) == PDF


def test_missing_blob(session: Session) -> None:
    store = PostgresBlobStore(session)
    missing = "0" * 64
    assert not store.exists(missing)
    with pytest.raises(BlobNotFound):
        store.get(missing)
    with pytest.raises(BlobNotFound):
        list(store.stream(missing))


def test_stream_returns_all_bytes_in_chunks(session: Session) -> None:
    store = PostgresBlobStore(session)
    data = bytes(range(256)) * 10 + b"tail"
    blob_hash = store.put(data, "application/octet-stream")
    chunks = list(store.stream(blob_hash, chunk_size=1000))
    assert [len(chunk) for chunk in chunks] == [1000, 1000, 564]
    assert b"".join(chunks) == data


def test_empty_blob_round_trips(session: Session) -> None:
    store = PostgresBlobStore(session)
    blob_hash = store.put(b"", "text/plain")
    assert store.get(blob_hash) == b""
    assert list(store.stream(blob_hash)) == []


def test_oversized_blob_is_rejected(session: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("llm_tradecraft_db.storage.blobs.MAX_BLOB_BYTES", 4)
    with pytest.raises(BlobTooLarge):
        PostgresBlobStore(session).put(b"12345", "text/plain")


def test_delete_unreferenced_blob(session: Session) -> None:
    store = PostgresBlobStore(session)
    blob_hash = store.put(PDF, "application/pdf")
    assert store.delete(blob_hash) is True
    assert not store.exists(blob_hash)


def test_shared_blob_survives_until_last_reference_is_gone(session: Session) -> None:
    store = PostgresBlobStore(session)
    blob_hash = store.put(PDF, "application/pdf")
    first = Report(filename="a.pdf", content_hash=blob_hash)
    second = Report(filename="b.pdf", content_hash=blob_hash)
    session.add_all([first, second])
    session.flush()

    assert store.delete(blob_hash) is False

    session.delete(first)
    assert store.delete(blob_hash) is False
    assert store.exists(blob_hash)

    session.delete(second)
    assert store.delete(blob_hash) is True
    assert not store.exists(blob_hash)


def test_figure_references_keep_blobs(session: Session) -> None:
    store = PostgresBlobStore(session)
    original = store.put(b"jpeg bytes", "image/jpeg")
    png = store.put(b"png bytes", "image/png")
    report = Report(filename="a.pdf")
    report.figures.append(Figure(ordinal=1, original_hash=original, image_hash=png))
    session.add(report)
    session.flush()

    assert store.delete(original) is False
    assert store.delete(png) is False

    session.delete(report)
    assert store.delete(original) is True
    assert store.delete(png) is True


def test_blob_rows_are_immutable(session: Session) -> None:
    blob_hash = PostgresBlobStore(session).put(PDF, "application/pdf")
    with pytest.raises(IntegrityError, match="immutable"), session.begin_nested():
        session.execute(
            text("UPDATE blob SET mime_type = 'text/html' WHERE hash = :hash"),
            {"hash": blob_hash},
        )


def test_delete_does_not_swallow_an_unrelated_failure(session: Session) -> None:
    store = PostgresBlobStore(session)
    blob_hash = store.put(PDF, "application/pdf")
    # A pending row with a dangling reference: the caller's mistake, not a
    # reference to the blob being deleted.
    with pytest.raises(IntegrityError, match="fk_report_content_hash_blob"), session.begin_nested():
        session.add(Report(filename="a.pdf", content_hash="f" * 64))
        store.delete(blob_hash)
    assert store.exists(blob_hash)


@pytest.mark.parametrize("chunk_size", [0, -1])
def test_stream_rejects_a_non_positive_chunk_size(session: Session, chunk_size: int) -> None:
    store = PostgresBlobStore(session)
    blob_hash = store.put(PDF, "application/pdf")
    with pytest.raises(ValueError, match="chunk_size"):
        list(store.stream(blob_hash, chunk_size=chunk_size))


PAGE = (
    b"<html><body>"
    + b"<p>The actor used a scheduled task for persistence.</p>" * 400
    + b"</body></html>"
)


def stored(session: Session, blob_hash: str) -> tuple[str, int, int]:
    return session.execute(
        text("SELECT encoding, size, octet_length(bytes) FROM blob WHERE hash = :hash"),
        {"hash": blob_hash},
    ).one()


def test_bytes_that_shrink_are_kept_compressed_and_read_back_as_given(session: Session) -> None:
    store = PostgresBlobStore(session)
    page = store.put(PAGE, "text/html")
    assert page == hashlib.sha256(PAGE).hexdigest()
    encoding, size, held = stored(session, page)
    assert (encoding, size) == ("zstd", len(PAGE)) and held < len(PAGE) // 10
    assert store.get_typed(page) == (PAGE, "text/html")
    assert store.mime_type(page) == "text/html"
    chunks = list(store.stream(page, chunk_size=5000))
    assert [len(chunk) for chunk in chunks] == [5000] * (len(PAGE) // 5000) + [len(PAGE) % 5000]
    assert b"".join(chunks) == PAGE
    # A chunk smaller than what is held, so the stored bytes come in pieces too.
    assert b"".join(store.stream(page, chunk_size=7)) == PAGE


def test_images_small_blobs_and_bytes_that_do_not_shrink_are_kept_as_they_are(
    session: Session,
) -> None:
    store = PostgresBlobStore(session)
    noise = hashlib.shake_256(b"seed").digest(50_000)
    for data, mime_type in (
        (PAGE, "image/png"),  # an image is not tried, whatever it holds
        (PAGE[:1000], "text/html"),
        (noise, "application/octet-stream"),
    ):
        blob_hash = store.put(data, mime_type)
        assert stored(session, blob_hash) == ("identity", len(data), len(data))
        assert store.get(blob_hash) == data
        assert b"".join(store.stream(blob_hash, chunk_size=4096)) == data


def test_a_compressed_blob_that_does_not_expand_to_its_size_is_refused(session: Session) -> None:
    store = PostgresBlobStore(session)
    page = store.put(PAGE, "text/html")
    session.execute(text("ALTER TABLE blob DISABLE TRIGGER blob_immutable"))
    session.execute(text("UPDATE blob SET size = size + 1 WHERE hash = :hash"), {"hash": page})
    with pytest.raises(BlobCorrupt):
        store.get(page)
    with pytest.raises(BlobCorrupt):
        list(store.stream(page))
    session.execute(
        text("UPDATE blob SET bytes = substring(bytes, 1, 20) WHERE hash = :hash"), {"hash": page}
    )
    with pytest.raises(BlobCorrupt):
        store.get(page)
    with pytest.raises(BlobCorrupt):
        list(store.stream(page))


def test_an_uncompressed_blob_must_be_as_long_as_its_size(session: Session) -> None:
    with pytest.raises(IntegrityError), session.begin_nested():
        session.execute(
            text(
                "INSERT INTO blob (hash, bytes, size, mime_type)"
                " VALUES (repeat('a', 64), 'abc'::bytea, 4, 'text/plain')"
            )
        )
    with pytest.raises(IntegrityError), session.begin_nested():
        session.execute(
            text(
                "INSERT INTO blob (hash, bytes, size, mime_type, encoding)"
                " VALUES (repeat('a', 64), 'abc'::bytea, 3, 'text/plain', 'gzip')"
            )
        )
