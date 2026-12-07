"""The embedding models in use become rows, so that one is added or dropped
without a migration (design 7.1a). The three that have a vector index
(0005, 0007) are the first rows.

Revision ID: 0016
Revises: 0015
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None

MIGRATED = {
    "ix_embedding_hnsw_cohere": "cohere.embed-v4:0",
    "ix_embedding_hnsw_titan": "amazon.titan-embed-text-v2:0",
    "ix_embedding_hnsw_openrouter_cohere_5_fast": "openrouter/cohere/embed-5-fast",
}
# One time for the three, the same in every database: the day of this
# migration, not of the indexes.
MIGRATED_AT = datetime(2026, 12, 1, tzinfo=UTC)


def upgrade() -> None:
    table = op.create_table(
        "embedding_model",
        sa.Column("id", sa.Integer(), sa.Identity(), nullable=False),
        sa.Column("model_id", sa.Text(), nullable=False),
        sa.Column("index_name", sa.Text(), nullable=False),
        sa.Column(
            "registered_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_embedding_model")),
        sa.UniqueConstraint("model_id", name=op.f("uq_embedding_model_model_id")),
        sa.UniqueConstraint("index_name", name=op.f("uq_embedding_model_index_name")),
    )
    op.bulk_insert(
        table,
        [
            {"model_id": model_id, "index_name": name, "registered_at": MIGRATED_AT}
            for name, model_id in MIGRATED.items()
        ],
    )


def downgrade() -> None:
    # Back to the three indexes the earlier migrations made, and no others:
    # the code of that revision stores vectors of those three models alone.
    # The indexes of models registered since are found on the table itself,
    # by the start of their names, and not by the names in the rows: the
    # application's role can write those. One statement, so that it is the
    # same when the downgrade is written out as SQL (--sql).
    kept = ", ".join(f"'{name}'" for name in MIGRATED)
    op.execute(
        f"""
        DO $$
        DECLARE found text;
        BEGIN
            FOR found IN
                SELECT indexname FROM pg_indexes
                WHERE schemaname = current_schema() AND tablename = 'embedding'
                  AND starts_with(indexname, 'ix_embedding_hnsw_')
                  AND indexname NOT IN ({kept})
            LOOP
                -- No format(): its percent sign is doubled when written as SQL.
                EXECUTE 'DROP INDEX ' || quote_ident(found);
            END LOOP;
        END $$
        """
    )
    for name, model_id in MIGRATED.items():
        op.create_index(
            name,
            "embedding",
            ["embedding"],
            unique=False,
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
            postgresql_where=sa.text(f"model_id = '{model_id}'"),
            if_not_exists=True,
        )
    op.drop_table("embedding_model")
