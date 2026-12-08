"""Behaviors linked to the names they belong to: the actor a report says
did a behavior, and the software it was done with (design 6.11). A run
records the model's pass; `behavior_mention` holds the links of the
latest one. `behavior_tool`, which nothing but test data wrote, goes.

Revision ID: 0018
Revises: 0017
"""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None

OLD_KINDS = (
    "'ingest', 'figure_capture', 'figure_enrichment', 'extraction', 'normalization',"
    " 'technique_mapping', 'entity_resolution', 'quality_scoring', 'indexing',"
    " 'duplicate_detection', 'brief_draft', 'embedding_backfill', 'attack_import',"
    " 'attack_remap', 'feed_poll', 'feed_triage', 'name_decision'"
)


def _created() -> sa.Column:
    return sa.Column(
        "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def upgrade() -> None:
    op.drop_table("behavior_tool")
    op.create_unique_constraint(
        op.f("uq_entity_mention_id_extraction_id"), "entity_mention", ["id", "extraction_id"]
    )
    op.create_table(
        "attribution_run",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("job_id", sa.BigInteger(), nullable=True),
        sa.Column("prompt_version", sa.Text(), nullable=False),
        sa.Column("model_alias", sa.Text(), nullable=False),
        sa.Column("model_id", sa.Text(), nullable=True),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        _created(),
        sa.CheckConstraint(
            "input_tokens >= 0 AND output_tokens >= 0",
            name=op.f("ck_attribution_run_tokens_nonnegative"),
        ),
        sa.ForeignKeyConstraint(
            ["extraction_id", "report_id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_attribution_run_extraction",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["job.id"],
            name=op.f("fk_attribution_run_job_id_job"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_attribution_run")),
        sa.UniqueConstraint(
            "id", "extraction_id", name=op.f("uq_attribution_run_id_extraction_id")
        ),
    )
    op.create_index("ix_attribution_run_extraction_id", "attribution_run", ["extraction_id"])
    op.create_index(op.f("ix_attribution_run_job_id"), "attribution_run", ["job_id"])
    op.create_table(
        "behavior_mention",
        sa.Column("behavior_id", sa.BigInteger(), nullable=False),
        sa.Column("mention_id", sa.BigInteger(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.Column("attribution_run_id", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(
            ["behavior_id", "extraction_id"],
            ["behavior.id", "behavior.extraction_id"],
            name="fk_behavior_mention_behavior",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["mention_id", "extraction_id"],
            ["entity_mention.id", "entity_mention.extraction_id"],
            name="fk_behavior_mention_mention",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["attribution_run_id", "extraction_id"],
            ["attribution_run.id", "attribution_run.extraction_id"],
            name="fk_behavior_mention_run",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("behavior_id", "mention_id", name=op.f("pk_behavior_mention")),
    )
    op.create_index("ix_behavior_mention_mention_id", "behavior_mention", ["mention_id"])
    op.create_index("ix_behavior_mention_extraction_id", "behavior_mention", ["extraction_id"])
    op.create_index(
        "ix_behavior_mention_attribution_run_id", "behavior_mention", ["attribution_run_id"]
    )

    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(op.f("ck_job_kind"), "job", f"kind IN ({OLD_KINDS}, 'attribution')")


def downgrade() -> None:
    # Before the old CHECK comes back: it refuses the kind.
    op.execute("DELETE FROM job WHERE kind = 'attribution'")
    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(op.f("ck_job_kind"), "job", f"kind IN ({OLD_KINDS})")

    op.drop_table("behavior_mention")
    op.drop_table("attribution_run")
    op.drop_constraint(op.f("uq_entity_mention_id_extraction_id"), "entity_mention", type_="unique")
    # Empty, as it was in every database but one seeded for tests.
    op.create_table(
        "behavior_tool",
        sa.Column("behavior_id", sa.BigInteger(), nullable=False),
        sa.Column("entity_id", sa.BigInteger(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.Column("entity_kind", sa.Text(), server_default="tool", nullable=False),
        sa.Column("mention_id", sa.BigInteger(), nullable=True),
        sa.Column("asserted_by_key_prefix", sa.Text(), nullable=True),
        _created(),
        sa.CheckConstraint("entity_kind = 'tool'", name=op.f("ck_behavior_tool_entity_is_tool")),
        sa.CheckConstraint(
            "mention_id IS NOT NULL OR asserted_by_key_prefix IS NOT NULL",
            name=op.f("ck_behavior_tool_has_provenance"),
        ),
        sa.ForeignKeyConstraint(
            ["behavior_id", "extraction_id"],
            ["behavior.id", "behavior.extraction_id"],
            name="fk_behavior_tool_behavior",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["entity_id", "entity_kind"],
            ["entity.id", "entity.kind"],
            name="fk_behavior_tool_entity",
        ),
        sa.ForeignKeyConstraint(
            ["mention_id", "extraction_id", "entity_id"],
            ["entity_mention.id", "entity_mention.extraction_id", "entity_mention.entity_id"],
            name="fk_behavior_tool_mention",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("behavior_id", "entity_id", name=op.f("pk_behavior_tool")),
    )
    op.create_index("ix_behavior_tool_entity_id", "behavior_tool", ["entity_id"], unique=False)
    op.create_index("ix_behavior_tool_mention_id", "behavior_tool", ["mention_id"], unique=False)
