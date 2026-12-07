"""Search: report sections, full-text columns, embeddings.

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.create_table(
        "report_section",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("heading", sa.Text(), nullable=True),
        sa.Column("start_line", sa.Integer(), nullable=False),
        sa.Column("end_line", sa.Integer(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed(
                "to_tsvector('english', coalesce(heading, '') || ' ' || text)", persisted=True
            ),
            nullable=False,
        ),
        sa.CheckConstraint("ordinal >= 1", name=op.f("ck_report_section_ordinal_positive")),
        sa.CheckConstraint(
            "start_line >= 1 AND end_line >= start_line",
            name=op.f("ck_report_section_line_range_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["report.id"],
            name=op.f("fk_report_section_report_id_report"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_report_section")),
        sa.UniqueConstraint(
            "report_id", "ordinal", name=op.f("uq_report_section_report_id_ordinal")
        ),
    )
    op.create_index(
        "ix_report_section_search_vector",
        "report_section",
        ["search_vector"],
        unique=False,
        postgresql_using="gin",
    )
    op.create_table(
        "embedding",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("report_section_id", sa.BigInteger(), nullable=True),
        sa.Column("behavior_id", sa.BigInteger(), nullable=True),
        sa.Column("model_id", sa.Text(), nullable=False),
        sa.Column("dimension", sa.Integer(), nullable=False),
        sa.Column("embedding", Vector(1024), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(report_section_id IS NULL) <> (behavior_id IS NULL)",
            name=op.f("ck_embedding_one_unit"),
        ),
        sa.CheckConstraint(
            "dimension = vector_dims(embedding)", name=op.f("ck_embedding_dimension_matches")
        ),
        sa.ForeignKeyConstraint(
            ["behavior_id"],
            ["behavior.id"],
            name=op.f("fk_embedding_behavior_id_behavior"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["report_section_id"],
            ["report_section.id"],
            name=op.f("fk_embedding_report_section_id_report_section"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_embedding")),
        sa.UniqueConstraint(
            "behavior_id",
            "model_id",
            "dimension",
            name=op.f("uq_embedding_behavior_id_model_id_dimension"),
        ),
        sa.UniqueConstraint(
            "report_section_id",
            "model_id",
            "dimension",
            name=op.f("uq_embedding_report_section_id_model_id_dimension"),
        ),
    )
    op.create_index(
        "ix_embedding_hnsw_cohere",
        "embedding",
        ["embedding"],
        unique=False,
        postgresql_using="hnsw",
        postgresql_ops={"embedding": "vector_cosine_ops"},
        postgresql_where=sa.text("model_id = 'cohere.embed-v4:0'"),
    )
    op.create_index(
        "ix_embedding_hnsw_titan",
        "embedding",
        ["embedding"],
        unique=False,
        postgresql_using="hnsw",
        postgresql_ops={"embedding": "vector_cosine_ops"},
        postgresql_where=sa.text("model_id = 'amazon.titan-embed-text-v2:0'"),
    )
    op.add_column(
        "behavior",
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('english', statement)", persisted=True),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_behavior_search_vector",
        "behavior",
        ["search_vector"],
        unique=False,
        postgresql_using="gin",
    )
    op.add_column(
        "entity_mention",
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('simple', surface_text)", persisted=True),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_entity_mention_search_vector",
        "entity_mention",
        ["search_vector"],
        unique=False,
        postgresql_using="gin",
    )
    op.add_column(
        "figure",
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed(
                "to_tsvector('english', coalesce(caption, '') || ' ' || coalesce(description, '') || ' ' || coalesce(ocr_text, ''))",
                persisted=True,
            ),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_figure_search_vector", "figure", ["search_vector"], unique=False, postgresql_using="gin"
    )
    op.add_column(
        "technical_detail",
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('simple', value)", persisted=True),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_technical_detail_search_vector",
        "technical_detail",
        ["search_vector"],
        unique=False,
        postgresql_using="gin",
    )


def downgrade() -> None:
    op.drop_index(
        "ix_technical_detail_search_vector", table_name="technical_detail", postgresql_using="gin"
    )
    op.drop_column("technical_detail", "search_vector")
    op.drop_index("ix_figure_search_vector", table_name="figure", postgresql_using="gin")
    op.drop_column("figure", "search_vector")
    op.drop_index(
        "ix_entity_mention_search_vector", table_name="entity_mention", postgresql_using="gin"
    )
    op.drop_column("entity_mention", "search_vector")
    op.drop_index("ix_behavior_search_vector", table_name="behavior", postgresql_using="gin")
    op.drop_column("behavior", "search_vector")
    op.drop_index(
        "ix_embedding_hnsw_titan",
        table_name="embedding",
        postgresql_using="hnsw",
        postgresql_ops={"embedding": "vector_cosine_ops"},
        postgresql_where=sa.text("model_id = 'amazon.titan-embed-text-v2:0'"),
    )
    op.drop_index(
        "ix_embedding_hnsw_cohere",
        table_name="embedding",
        postgresql_using="hnsw",
        postgresql_ops={"embedding": "vector_cosine_ops"},
        postgresql_where=sa.text("model_id = 'cohere.embed-v4:0'"),
    )
    op.drop_table("embedding")
    op.drop_index(
        "ix_report_section_search_vector", table_name="report_section", postgresql_using="gin"
    )
    op.drop_table("report_section")
    # The vector extension is left installed: it may predate this migration.
