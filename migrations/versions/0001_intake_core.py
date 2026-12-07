"""Intake core: blob, report, job, figure, api_key, audit_log.

Revision ID: 0001
Revises:
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

TIMESTAMP = sa.DateTime(timezone=True)
NOW = sa.func.now()


def upgrade() -> None:
    op.create_table(
        "blob",
        sa.Column("hash", sa.Text, nullable=False),
        sa.Column("bytes", sa.LargeBinary, nullable=False),
        sa.Column("size", sa.BigInteger, nullable=False),
        sa.Column("mime_type", sa.Text, nullable=False),
        sa.Column("created_at", TIMESTAMP, nullable=False, server_default=NOW),
        sa.PrimaryKeyConstraint("hash", name="pk_blob"),
        sa.CheckConstraint("hash ~ '^[0-9a-f]{64}$'", name=op.f("ck_blob_hash_sha256_hex")),
        sa.CheckConstraint("size = octet_length(bytes)", name=op.f("ck_blob_size_matches")),
    )
    # Payloads are already compressed (PDF, PNG). EXTERNAL skips a wasted
    # compression pass and lets substring() read slices for streaming.
    op.execute("ALTER TABLE blob ALTER COLUMN bytes SET STORAGE EXTERNAL")
    op.execute(
        """
        CREATE FUNCTION blob_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'blob rows are immutable'
                USING ERRCODE = 'integrity_constraint_violation';
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER blob_immutable BEFORE UPDATE ON blob"
        " FOR EACH ROW EXECUTE FUNCTION blob_immutable()"
    )

    op.create_table(
        "report",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("state", sa.Text, nullable=False, server_default="ingesting"),
        sa.Column("title", sa.Text),
        sa.Column("publisher", sa.Text),
        sa.Column("published_on", sa.Date),
        sa.Column("source_url", sa.Text),
        sa.Column("final_url", sa.Text),
        sa.Column("filename", sa.Text),
        sa.Column("mime_type", sa.Text),
        sa.Column("content_hash", sa.Text),
        sa.Column("snapshot_hash", sa.Text),
        sa.Column("converted_markdown", sa.Text),
        sa.Column("draft_markdown", sa.Text),
        sa.Column("confirmed_markdown", sa.Text),
        sa.Column("line_count", sa.Integer),
        sa.Column("confirmed_at", TIMESTAMP),
        sa.Column("quality_score", sa.Float),
        sa.Column("quality_breakdown", JSONB),
        sa.Column("quality_override", sa.Float),
        sa.Column("created_by_key_prefix", sa.Text),
        sa.Column("ingested_at", TIMESTAMP, nullable=False, server_default=NOW),
        sa.Column("updated_at", TIMESTAMP, nullable=False, server_default=NOW),
        sa.PrimaryKeyConstraint("id", name="pk_report"),
        sa.ForeignKeyConstraint(
            ["content_hash"], ["blob.hash"], name="fk_report_content_hash_blob", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["snapshot_hash"],
            ["blob.hash"],
            name="fk_report_snapshot_hash_blob",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "state IN ('ingesting', 'awaiting_review', 'capturing_figures',"
            " 'awaiting_figure_selection', 'enriching', 'ready', 'failed')",
            name=op.f("ck_report_state"),
        ),
        sa.CheckConstraint(
            "source_url IS NOT NULL OR filename IS NOT NULL", name=op.f("ck_report_has_source")
        ),
        sa.CheckConstraint(
            "(confirmed_markdown IS NULL) = (line_count IS NULL)"
            " AND (confirmed_markdown IS NULL) = (confirmed_at IS NULL)",
            name=op.f("ck_report_confirmation_complete"),
        ),
        sa.CheckConstraint(
            "state IN ('ingesting', 'awaiting_review', 'failed') OR confirmed_markdown IS NOT NULL",
            name=op.f("ck_report_confirmed_before_processing"),
        ),
        sa.CheckConstraint("line_count >= 0", name=op.f("ck_report_line_count_nonnegative")),
    )
    op.create_index("ix_report_content_hash", "report", ["content_hash"])
    op.create_index("ix_report_snapshot_hash", "report", ["snapshot_hash"])
    # Original bytes and confirmed text never change once set: citations are
    # line ranges into the confirmed Markdown.
    op.execute(
        """
        CREATE FUNCTION report_frozen_fields() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.content_hash IS NOT NULL
               AND NEW.content_hash IS DISTINCT FROM OLD.content_hash THEN
                RAISE EXCEPTION 'report.content_hash is immutable once set'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF OLD.confirmed_markdown IS NOT NULL
               AND (NEW.confirmed_markdown IS DISTINCT FROM OLD.confirmed_markdown
                    OR NEW.line_count IS DISTINCT FROM OLD.line_count
                    OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at) THEN
                RAISE EXCEPTION 'report confirmed text is frozen'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER report_frozen_fields BEFORE UPDATE ON report"
        " FOR EACH ROW EXECUTE FUNCTION report_frozen_fields()"
    )

    op.create_table(
        "job",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("state", sa.Text, nullable=False, server_default="queued"),
        sa.Column("report_id", sa.BigInteger),
        sa.Column("idempotency_key", sa.Text),
        sa.Column("attempts", sa.Integer, nullable=False, server_default=sa.text("0")),
        sa.Column("error", sa.Text),
        sa.Column("run_metadata", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_by_key_prefix", sa.Text),
        sa.Column("created_at", TIMESTAMP, nullable=False, server_default=NOW),
        sa.Column("started_at", TIMESTAMP),
        sa.Column("heartbeat_at", TIMESTAMP),
        sa.Column("finished_at", TIMESTAMP),
        sa.PrimaryKeyConstraint("id", name="pk_job"),
        sa.ForeignKeyConstraint(
            ["report_id"], ["report.id"], name="fk_job_report_id_report", ondelete="CASCADE"
        ),
        sa.UniqueConstraint("kind", "idempotency_key", name="uq_job_kind_idempotency_key"),
        sa.CheckConstraint(
            "kind IN ('ingest', 'figure_capture', 'figure_enrichment', 'extraction',"
            " 'normalization', 'technique_mapping', 'entity_resolution', 'quality_scoring',"
            " 'indexing', 'duplicate_detection', 'brief_draft', 'embedding_backfill',"
            " 'attack_import')",
            name=op.f("ck_job_kind"),
        ),
        sa.CheckConstraint(
            "state IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')",
            name=op.f("ck_job_state"),
        ),
        sa.CheckConstraint("attempts >= 0", name=op.f("ck_job_attempts_nonnegative")),
    )
    op.create_index("ix_job_report_id", "job", ["report_id"])
    op.create_index("ix_job_state_kind", "job", ["state", "kind"])

    op.create_table(
        "figure",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("report_id", sa.BigInteger, nullable=False),
        sa.Column("ordinal", sa.Integer, nullable=False),
        sa.Column("original_hash", sa.Text, nullable=False),
        sa.Column("png_hash", sa.Text),
        sa.Column("source_url", sa.Text),
        sa.Column("width", sa.Integer),
        sa.Column("height", sa.Integer),
        sa.Column("caption", sa.Text),
        sa.Column("anchor_line", sa.Integer),
        sa.Column("relevance", sa.Text, nullable=False, server_default="undecided"),
        sa.Column("relevance_source", sa.Text),
        sa.Column("description", sa.Text),
        sa.Column("ocr_text", sa.Text),
        sa.Column("enrichment_job_id", sa.BigInteger),
        sa.Column("created_at", TIMESTAMP, nullable=False, server_default=NOW),
        sa.PrimaryKeyConstraint("id", name="pk_figure"),
        sa.ForeignKeyConstraint(
            ["report_id"], ["report.id"], name="fk_figure_report_id_report", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["original_hash"],
            ["blob.hash"],
            name="fk_figure_original_hash_blob",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["png_hash"], ["blob.hash"], name="fk_figure_png_hash_blob", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["enrichment_job_id"],
            ["job.id"],
            name="fk_figure_enrichment_job_id_job",
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint("report_id", "ordinal", name="uq_figure_report_id_ordinal"),
        sa.CheckConstraint("ordinal >= 1", name=op.f("ck_figure_ordinal_positive")),
        sa.CheckConstraint("anchor_line >= 1", name=op.f("ck_figure_anchor_line_positive")),
        sa.CheckConstraint("width > 0 AND height > 0", name=op.f("ck_figure_dimensions_positive")),
        sa.CheckConstraint(
            "relevance IN ('undecided', 'relevant', 'irrelevant')", name=op.f("ck_figure_relevance")
        ),
        sa.CheckConstraint(
            "relevance_source IN ('heuristic', 'model', 'operator')",
            name=op.f("ck_figure_relevance_source"),
        ),
        sa.CheckConstraint(
            "(relevance = 'undecided') = (relevance_source IS NULL)",
            name=op.f("ck_figure_relevance_has_source"),
        ),
    )
    op.create_index("ix_figure_original_hash", "figure", ["original_hash"])
    op.create_index("ix_figure_png_hash", "figure", ["png_hash"])
    op.create_index("ix_figure_enrichment_job_id", "figure", ["enrichment_job_id"])

    op.create_table(
        "api_key",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("prefix", sa.Text, nullable=False),
        sa.Column("key_hash", sa.Text, nullable=False),
        sa.Column("role", sa.Text, nullable=False),
        sa.Column("created_at", TIMESTAMP, nullable=False, server_default=NOW),
        sa.Column("expires_at", TIMESTAMP),
        sa.Column("revoked_at", TIMESTAMP),
        sa.PrimaryKeyConstraint("id", name="pk_api_key"),
        sa.UniqueConstraint("prefix", name="uq_api_key_prefix"),
        sa.UniqueConstraint("key_hash", name="uq_api_key_key_hash"),
        sa.CheckConstraint(
            "role IN ('reader', 'submitter', 'operator')", name=op.f("ck_api_key_role")
        ),
    )

    op.create_table(
        "audit_log",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("at", TIMESTAMP, nullable=False, server_default=NOW),
        sa.Column("key_prefix", sa.Text, nullable=False),
        sa.Column("action", sa.Text, nullable=False),
        sa.Column("target_type", sa.Text, nullable=False),
        sa.Column("target_id", sa.BigInteger),
        sa.Column("detail", JSONB),
        sa.PrimaryKeyConstraint("id", name="pk_audit_log"),
    )
    op.create_index("ix_audit_log_at", "audit_log", ["at"])
    op.create_index("ix_audit_log_target", "audit_log", ["target_type", "target_id"])


def downgrade() -> None:
    op.drop_table("audit_log")
    op.drop_table("api_key")
    op.drop_table("figure")
    op.drop_table("job")
    op.drop_table("report")
    op.execute("DROP FUNCTION report_frozen_fields()")
    op.drop_table("blob")
    op.execute("DROP FUNCTION blob_immutable()")
