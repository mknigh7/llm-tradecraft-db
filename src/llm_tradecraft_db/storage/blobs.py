"""Blob storage interface (design section 4.4).

The only code that touches the `blob` table. Every operation runs inside the
caller's transaction, so a blob and the row that references it commit, or
roll back, together.

Bytes that shrink are kept compressed (`encoding`). The hash and `size` are
always those of the bytes as they were given, and those are the bytes every
reader gets back.
"""

import hashlib
from collections.abc import Iterator
from compression import zstd
from typing import Protocol

from psycopg import errors as pg_errors
from sqlalchemy import delete, exists, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.models import Blob

MAX_BLOB_BYTES = 100 * 1024 * 1024  # intake cap
DEFAULT_CHUNK_BYTES = 1024 * 1024

IDENTITY = "identity"
ZSTD = "zstd"
# Pages of HTML come to about a fifth at this level, and a higher one gains
# little for several times the work.
ZSTD_LEVEL = 9
# Too small to be worth a second form.
MIN_PACKED_BYTES = 1024
# Kept compressed only when it is at most this much of the original. An
# upload that is a PDF, say, is tried and mostly left as it is.
KEEP_RATIO = 0.9


class BlobNotFound(LookupError):
    pass


class BlobTooLarge(ValueError):
    pass


class BlobCorrupt(RuntimeError):
    """What is stored does not expand to the bytes it was made from."""


def pack(data: bytes, mime_type: str) -> tuple[bytes, str]:
    """The bytes as they are stored, and the encoding they are stored in.

    Images are compressed already (PNG, WebP, JPEG) and are never tried.
    """
    if mime_type.startswith("image/") or len(data) < MIN_PACKED_BYTES:
        return data, IDENTITY
    packed = zstd.compress(data, level=ZSTD_LEVEL)
    if len(packed) > len(data) * KEEP_RATIO:
        return data, IDENTITY
    return packed, ZSTD


def unpack(stored: bytes, encoding: str, size: int) -> bytes:
    if encoding == IDENTITY:
        return stored
    try:
        data = zstd.decompress(stored)
    except zstd.ZstdError as error:
        raise BlobCorrupt(str(error)) from None
    if len(data) != size:
        raise BlobCorrupt(f"{len(data)} bytes where {size} were stored")
    return data


class BlobStore(Protocol):
    def put(self, data: bytes, mime_type: str) -> str:
        """Store bytes and return their SHA-256 hex hash. Idempotent."""

    def get(self, blob_hash: str) -> bytes: ...

    def get_typed(self, blob_hash: str) -> tuple[bytes, str]:
        """The bytes and the media type they were stored with."""

    def stream(self, blob_hash: str, chunk_size: int = DEFAULT_CHUNK_BYTES) -> Iterator[bytes]: ...

    def exists(self, blob_hash: str) -> bool: ...

    def delete(self, blob_hash: str) -> bool:
        """Delete the blob unless a row still references it.

        Returns True if the blob is gone, False if it was kept because it is
        still referenced. Remove the caller's own reference first.
        """


class PostgresBlobStore:
    def __init__(self, session: Session) -> None:
        self._session = session

    def put(self, data: bytes, mime_type: str) -> str:
        if len(data) > MAX_BLOB_BYTES:
            raise BlobTooLarge(f"{len(data)} bytes exceeds the {MAX_BLOB_BYTES} byte limit")
        blob_hash = hashlib.sha256(data).hexdigest()
        stored, encoding = pack(data, mime_type)
        self._session.execute(
            insert(Blob)
            .values(
                hash=blob_hash,
                bytes=stored,
                size=len(data),
                mime_type=mime_type,
                encoding=encoding,
            )
            .on_conflict_do_nothing(index_elements=[Blob.hash])
        )
        return blob_hash

    def get(self, blob_hash: str) -> bytes:
        return self.get_typed(blob_hash)[0]

    def get_typed(self, blob_hash: str) -> tuple[bytes, str]:
        row = self._session.execute(
            select(Blob.bytes, Blob.encoding, Blob.size, Blob.mime_type).where(
                Blob.hash == blob_hash
            )
        ).one_or_none()
        if row is None:
            raise BlobNotFound(blob_hash)
        stored, encoding, size, mime_type = row
        return unpack(bytes(stored), encoding, size), mime_type

    def mime_type(self, blob_hash: str) -> str:
        """The media type a blob was stored with, without reading its bytes."""
        mime_type = self._session.scalar(select(Blob.mime_type).where(Blob.hash == blob_hash))
        if mime_type is None:
            raise BlobNotFound(blob_hash)
        return mime_type

    def stream(self, blob_hash: str, chunk_size: int = DEFAULT_CHUNK_BYTES) -> Iterator[bytes]:
        if chunk_size <= 0:
            raise ValueError("chunk_size must be positive")
        row = self._session.execute(
            select(Blob.size, Blob.encoding, func.octet_length(Blob.bytes)).where(
                Blob.hash == blob_hash
            )
        ).one_or_none()
        if row is None:
            raise BlobNotFound(blob_hash)
        size, encoding, stored_size = row
        stored = self._slices(blob_hash, stored_size, chunk_size)
        if encoding == IDENTITY:
            yield from stored
            return
        yield from _expand(stored, size, chunk_size)

    def _slices(self, blob_hash: str, stored_size: int, chunk_size: int) -> Iterator[bytes]:
        # The column uses EXTERNAL storage, so each slice is read without
        # fetching the whole value.
        for offset in range(0, stored_size, chunk_size):
            chunk = self._session.scalar(
                select(func.substring(Blob.bytes, offset + 1, chunk_size)).where(
                    Blob.hash == blob_hash
                )
            )
            if chunk is None:
                raise BlobNotFound(blob_hash)
            yield bytes(chunk)

    def exists(self, blob_hash: str) -> bool:
        return bool(self._session.scalar(select(exists().where(Blob.hash == blob_hash))))

    def delete(self, blob_hash: str) -> bool:
        # The foreign keys onto blob.hash are the reference count: the delete
        # fails if any row still points here. A concurrent insert of a new
        # reference locks the blob row, so it cannot slip past the delete.
        #
        # Flush first: begin_nested() flushes pending changes before it opens
        # the savepoint, and a failure there is the caller's, not a reference.
        self._session.flush()
        try:
            with self._session.begin_nested():
                self._session.execute(delete(Blob).where(Blob.hash == blob_hash))
        except IntegrityError as exc:
            if isinstance(exc.orig, pg_errors.ForeignKeyViolation):
                return False
            raise
        return True


def _expand(stored: Iterator[bytes], size: int, chunk_size: int) -> Iterator[bytes]:
    """The original bytes of a compressed blob, `chunk_size` at a time."""
    expander = zstd.ZstdDecompressor()
    pending = bytearray()
    given = 0
    try:
        for piece in stored:
            while True:
                pending += expander.decompress(piece, max_length=chunk_size - len(pending))
                piece = b""
                if len(pending) == chunk_size:
                    given += chunk_size
                    yield bytes(pending)
                    pending.clear()
                if expander.eof or expander.needs_input:
                    break
    except zstd.ZstdError as error:
        raise BlobCorrupt(str(error)) from None
    if pending:
        given += len(pending)
        yield bytes(pending)
    if given != size or not expander.eof:
        raise BlobCorrupt(f"{given} bytes where {size} were stored")
