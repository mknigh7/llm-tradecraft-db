"""Blobs that shrink are kept compressed, and a figure's own copy is no
longer a PNG by name (design 4.4, 6.10).

`blob.encoding` says how `bytes` holds the content. The blobs already there
that are not images are compressed here, by the rule the store applies to
new ones (`storage.blobs.pack`, copied so that this migration stays what it
is). `hash` and `size` stay those of the content.

`figure.png_hash` becomes `image_hash`: the copy is a lossless WebP from now
on. The copies already there stay PNGs and are served as such, until
`llm-tradecraft-admin figures recode` re-encodes them.

Two limits. The downgrade does not turn WebP copies back into PNGs: the code
of 0016 cannot read the figures captured or re-encoded since, and the way
back from them is the dump taken before the upgrade. Written out as SQL
(`--sql`) the upgrade compresses nothing, which leaves every blob valid and
only larger than it could be.

Revision ID: 0017
Revises: 0016
"""

from compression import zstd

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None

ZSTD_LEVEL = 9
MIN_PACKED_BYTES = 1024
KEEP_RATIO = 0.9


def upgrade() -> None:
    op.add_column(
        "blob", sa.Column("encoding", sa.Text(), server_default="identity", nullable=False)
    )
    op.drop_constraint(op.f("ck_blob_size_matches"), "blob", type_="check")
    op.create_check_constraint(
        op.f("ck_blob_size_matches"), "blob", "encoding <> 'identity' OR size = octet_length(bytes)"
    )
    op.create_check_constraint(op.f("ck_blob_encoding"), "blob", "encoding IN ('identity', 'zstd')")
    op.alter_column("figure", "png_hash", new_column_name="image_hash")
    op.execute("ALTER INDEX ix_figure_png_hash RENAME TO ix_figure_image_hash")
    op.execute(
        "ALTER TABLE figure RENAME CONSTRAINT fk_figure_png_hash_blob TO fk_figure_image_hash_blob"
    )
    if not op.get_context().as_sql:
        _recode(_pack, "encoding = 'identity' AND mime_type NOT LIKE 'image/%'")


def downgrade() -> None:
    if not op.get_context().as_sql:
        _recode(_unpack, "encoding = 'zstd'")
    else:
        # Written out as SQL, nothing can be expanded: refuse compressed rows.
        op.execute(
            "DO $$ BEGIN IF EXISTS (SELECT FROM blob WHERE encoding <> 'identity') THEN"
            " RAISE EXCEPTION 'compressed blobs: downgrade with a connection'; END IF; END $$"
        )
    op.execute(
        "ALTER TABLE figure RENAME CONSTRAINT fk_figure_image_hash_blob TO fk_figure_png_hash_blob"
    )
    op.execute("ALTER INDEX ix_figure_image_hash RENAME TO ix_figure_png_hash")
    op.alter_column("figure", "image_hash", new_column_name="png_hash")
    op.drop_constraint(op.f("ck_blob_encoding"), "blob", type_="check")
    op.drop_constraint(op.f("ck_blob_size_matches"), "blob", type_="check")
    op.drop_column("blob", "encoding")
    op.create_check_constraint(op.f("ck_blob_size_matches"), "blob", "size = octet_length(bytes)")


def _pack(stored: bytes) -> tuple[bytes, str] | None:
    if len(stored) < MIN_PACKED_BYTES:
        return None
    packed = zstd.compress(stored, level=ZSTD_LEVEL)
    if len(packed) > len(stored) * KEEP_RATIO:
        return None
    return packed, "zstd"


def _unpack(stored: bytes) -> tuple[bytes, str] | None:
    return zstd.decompress(stored), "identity"


def _recode(change, where: str) -> None:
    """Rewrite the stored form of the blobs `where` picks, one at a time.

    Blob rows are immutable (a trigger); it is off for these updates alone,
    which change how the content is held and not the content. The switch is
    part of the migration's transaction.
    """
    connection = op.get_bind()
    hashes = connection.scalars(sa.text(f"SELECT hash FROM blob WHERE {where}")).all()
    if not hashes:
        return
    op.execute("ALTER TABLE blob DISABLE TRIGGER blob_immutable")
    for blob_hash in hashes:
        stored = connection.scalar(
            sa.text("SELECT bytes FROM blob WHERE hash = :hash"), {"hash": blob_hash}
        )
        changed = change(bytes(stored))
        if changed is None:
            continue
        connection.execute(
            sa.text("UPDATE blob SET bytes = :bytes, encoding = :encoding WHERE hash = :hash"),
            {"bytes": changed[0], "encoding": changed[1], "hash": blob_hash},
        )
    op.execute("ALTER TABLE blob ENABLE TRIGGER blob_immutable")
