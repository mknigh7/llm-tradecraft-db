"""Who a report says was attacked (design 6.11): a `targeting` job has a
model read a report for the sectors, countries and regions it names as
attacked. A run records the pass; `target` holds the statements of the
latest one, each with its place in the report, and `target_mention` the
actor names a statement is made of.

Revision ID: 0021
Revises: 0020
"""

import sqlalchemy as sa
from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None

OLD_KINDS = (
    "'ingest', 'figure_capture', 'figure_enrichment', 'extraction', 'normalization',"
    " 'technique_mapping', 'entity_resolution', 'quality_scoring', 'indexing',"
    " 'duplicate_detection', 'brief_draft', 'embedding_backfill', 'attack_import',"
    " 'attack_remap', 'feed_poll', 'feed_triage', 'name_decision', 'attribution'"
)
# The lists of `llm_tradecraft_db.targets` as they are at this migration.
SECTORS = (
    "'agriculture', 'aerospace', 'automotive', 'chemical', 'commercial', "
    "'communications', 'construction', 'defense', 'education', 'energy', 'entertainment', "
    "'financial-services', 'government', 'emergency-services', 'government-local', "
    "'government-national', 'government-public-services', 'government-regional', "
    "'healthcare', 'hospitality-leisure', 'infrastructure', 'dams', 'nuclear', 'water', "
    "'insurance', 'manufacturing', 'mining', 'non-profit', 'pharmaceuticals', 'retail', "
    "'technology', 'telecommunications', 'transportation', 'utilities'"
)
REGIONS = (
    "'africa', 'eastern-africa', 'middle-africa', 'northern-africa', 'southern-africa', "
    "'western-africa', 'americas', 'latin-america-caribbean', 'caribbean', "
    "'central-america', 'south-america', 'northern-america', 'asia', 'central-asia', "
    "'eastern-asia', 'southern-asia', 'south-eastern-asia', 'western-asia', 'europe', "
    "'eastern-europe', 'northern-europe', 'southern-europe', 'western-europe', 'oceania', "
    "'australia-new-zealand', 'melanesia', 'micronesia', 'polynesia', 'antarctica'"
)


def _created() -> sa.Column:
    return sa.Column(
        "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def upgrade() -> None:
    op.create_table(
        "targeting_run",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("job_id", sa.BigInteger(), nullable=True),
        sa.Column("prompt_version", sa.Text(), nullable=False),
        sa.Column("model_alias", sa.Text(), nullable=False),
        sa.Column("model_id", sa.Text(), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        _created(),
        sa.CheckConstraint(
            "input_tokens >= 0 AND output_tokens >= 0",
            name=op.f("ck_targeting_run_tokens_nonnegative"),
        ),
        sa.ForeignKeyConstraint(
            ["extraction_id", "report_id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_targeting_run_extraction",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"], ["job.id"], name=op.f("fk_targeting_run_job_id_job"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_targeting_run")),
        sa.UniqueConstraint("id", "extraction_id", name=op.f("uq_targeting_run_id_extraction_id")),
    )
    op.create_index("ix_targeting_run_extraction_id", "targeting_run", ["extraction_id"])
    op.create_index(op.f("ix_targeting_run_job_id"), "targeting_run", ["job_id"])
    op.create_table(
        "target",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("targeting_run_id", sa.BigInteger(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column("as_written", sa.Text(), nullable=False),
        sa.Column("start_line", sa.Integer(), nullable=True),
        sa.Column("end_line", sa.Integer(), nullable=True),
        sa.Column("figure_id", sa.BigInteger(), nullable=True),
        sa.CheckConstraint(
            "(figure_id IS NULL) <> (start_line IS NULL)",
            name=op.f("ck_target_one_source_location"),
        ),
        sa.CheckConstraint(
            "(start_line IS NULL) = (end_line IS NULL)", name=op.f("ck_target_line_range_complete")
        ),
        sa.CheckConstraint(
            "start_line >= 1 AND end_line >= start_line", name=op.f("ck_target_line_range_valid")
        ),
        sa.CheckConstraint("kind IN ('sector', 'country', 'region')", name=op.f("ck_target_kind")),
        sa.CheckConstraint(
            f"kind <> 'sector' OR value IN ({SECTORS})", name=op.f("ck_target_sector_listed")
        ),
        sa.CheckConstraint(
            f"kind <> 'region' OR value IN ({REGIONS})", name=op.f("ck_target_region_listed")
        ),
        sa.CheckConstraint(
            "kind <> 'country' OR value ~ '^[A-Z]{2}$'", name=op.f("ck_target_country_code")
        ),
        sa.CheckConstraint("as_written <> ''", name=op.f("ck_target_as_written_not_empty")),
        sa.ForeignKeyConstraint(
            ["extraction_id", "report_id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_target_extraction",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["targeting_run_id", "extraction_id"],
            ["targeting_run.id", "targeting_run.extraction_id"],
            name="fk_target_run",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["figure_id", "report_id"],
            ["figure.id", "figure.report_id"],
            name=op.f("fk_target_figure_id_report_id_figure"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_target")),
        sa.UniqueConstraint("id", "extraction_id", name=op.f("uq_target_id_extraction_id")),
    )
    op.create_index("ix_target_extraction_id", "target", ["extraction_id"])
    op.create_index("ix_target_kind_value", "target", ["kind", "value"])
    op.create_index("ix_target_targeting_run_id", "target", ["targeting_run_id"])
    op.create_index("ix_target_figure_id", "target", ["figure_id"])
    op.create_table(
        "target_mention",
        sa.Column("target_id", sa.BigInteger(), nullable=False),
        sa.Column("mention_id", sa.BigInteger(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(
            ["target_id", "extraction_id"],
            ["target.id", "target.extraction_id"],
            name="fk_target_mention_target",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["mention_id", "extraction_id"],
            ["entity_mention.id", "entity_mention.extraction_id"],
            name="fk_target_mention_mention",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("target_id", "mention_id", name=op.f("pk_target_mention")),
    )
    op.create_index("ix_target_mention_mention_id", "target_mention", ["mention_id"])
    op.create_index("ix_target_mention_extraction_id", "target_mention", ["extraction_id"])

    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(op.f("ck_job_kind"), "job", f"kind IN ({OLD_KINDS}, 'targeting')")


def downgrade() -> None:
    # Before the old CHECK comes back: it refuses the kind.
    op.execute("DELETE FROM job WHERE kind = 'targeting'")
    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(op.f("ck_job_kind"), "job", f"kind IN ({OLD_KINDS})")

    op.drop_table("target_mention")
    op.drop_table("target")
    op.drop_table("targeting_run")
