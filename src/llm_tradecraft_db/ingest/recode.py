"""Re-encoding the figures' copies that were stored as PNGs (before
migration 0017) as they are stored now. Run by `llm-tradecraft-admin
figures recode`.

The bytes read here are PNGs this service wrote, not what a report led to,
so they are decoded in the command's own process.
"""

from dataclasses import dataclass

from sqlalchemy import exists, select, update
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.models import Figure
from llm_tradecraft_db.ingest import figures
from llm_tradecraft_db.storage.blobs import BlobNotFound, PostgresBlobStore


@dataclass
class Recoded:
    changed: int = 0
    # Copies that could not be re-encoded, and stay as they are.
    left: int = 0
    # Copies that are also a figure's original (a region of a PDF, mostly):
    # the PNG would stay for that, with a WebP beside it.
    shared: int = 0
    bytes_before: int = 0
    bytes_after: int = 0


def recode_figures(session: Session) -> Recoded:
    """Each copy is committed on its own, so the command can be stopped and
    run again; one that is done already is passed over.

    Not for while the workers run: a job that has read which blob a figure
    has would not find it once it is replaced."""
    blobs = PostgresBlobStore(session)
    hashes = session.scalars(
        select(Figure.image_hash).where(Figure.image_hash.is_not(None)).distinct()
    ).all()
    session.commit()
    done = Recoded()
    for old in hashes:
        try:
            if blobs.mime_type(old) != figures.PNG:
                session.commit()
                continue
            if session.scalar(select(exists().where(Figure.original_hash == old))):
                done.shared += 1
                session.commit()
                continue
            stored = blobs.get(old)
        except BlobNotFound:
            # The report was deleted since the list was read.
            session.commit()
            continue
        try:
            data = figures.recode(stored)
        except figures.Unusable:
            done.left += 1
            session.commit()
            continue
        new = blobs.put(data, figures.STORED)
        moved = session.execute(
            update(Figure).where(Figure.image_hash == old).values(image_hash=new)
        ).rowcount
        if not moved:
            # The report was deleted meanwhile, and its pictures with it.
            blobs.delete(new)
            session.commit()
            continue
        blobs.delete(old)
        session.commit()
        done.changed += 1
        done.bytes_before += len(stored)
        done.bytes_after += len(data)
    return done
