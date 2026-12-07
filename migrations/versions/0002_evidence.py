"""Evidence: extraction, behavior, behavior_source, technical_detail, entity_mention.

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

TIMESTAMP = sa.DateTime(timezone=True)
NOW = sa.func.now()
EMPTY_ARRAY = sa.text("'[]'::jsonb")
EVIDENCE_TABLES = (
    "extraction",
    "behavior",
    "behavior_source",
    "technical_detail",
    "entity_mention",
)


def source_location(table: str) -> list[sa.schema.SchemaItem]:
    """Columns and constraints for a row citing one line range or one figure."""
    return [
        sa.Column("start_line", sa.Integer),
        sa.Column("end_line", sa.Integer),
        sa.Column("figure_id", sa.BigInteger),
        # Deferred to commit. Deleting a report removes the figure and the
        # citing row through separate cascade paths, and an immediate check
        # would see the figure go first.
        sa.ForeignKeyConstraint(
            ["figure_id", "report_id"],
            ["figure.id", "figure.report_id"],
            name=f"fk_{table}_figure_id_report_id_figure",
            deferrable=True,
            initially="DEFERRED",
        ),
        sa.CheckConstraint(
            "(figure_id IS NULL) <> (start_line IS NULL)",
            name=op.f(f"ck_{table}_one_source_location"),
        ),
        sa.CheckConstraint(
            "(start_line IS NULL) = (end_line IS NULL)",
            name=op.f(f"ck_{table}_line_range_complete"),
        ),
        sa.CheckConstraint(
            "start_line >= 1 AND end_line >= start_line",
            name=op.f(f"ck_{table}_line_range_valid"),
        ),
    ]


def extraction_in_same_report(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["extraction_id", "report_id"],
        ["extraction.id", "extraction.report_id"],
        name=f"fk_{table}_extraction_id_report_id_extraction",
        ondelete="CASCADE",
    )


def upgrade() -> None:
    op.create_unique_constraint("uq_figure_id_report_id", "figure", ["id", "report_id"])

    op.create_table(
        "extraction",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("report_id", sa.BigInteger, nullable=False),
        sa.Column("job_id", sa.BigInteger),
        sa.Column("document", JSONB, nullable=False),
        sa.Column("prompt_version", sa.Text, nullable=False),
        sa.Column("schema_version", sa.Text, nullable=False),
        sa.Column("model_alias", sa.Text, nullable=False),
        sa.Column("model_id", sa.Text, nullable=False),
        sa.Column("input_tokens", sa.Integer),
        sa.Column("output_tokens", sa.Integer),
        sa.Column("created_at", TIMESTAMP, nullable=False, server_default=NOW),
        sa.PrimaryKeyConstraint("id", name="pk_extraction"),
        sa.ForeignKeyConstraint(
            ["report_id"], ["report.id"], name="fk_extraction_report_id_report", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["job_id"], ["job.id"], name="fk_extraction_job_id_job", ondelete="SET NULL"
        ),
        sa.UniqueConstraint("id", "report_id", name="uq_extraction_id_report_id"),
        sa.CheckConstraint(
            "input_tokens >= 0 AND output_tokens >= 0",
            name=op.f("ck_extraction_tokens_nonnegative"),
        ),
    )
    op.create_index("ix_extraction_report_id", "extraction", ["report_id"])
    op.create_index("ix_extraction_job_id", "extraction", ["job_id"])

    # Composite, so a report can only activate one of its own extractions.
    op.add_column("report", sa.Column("active_extraction_id", sa.BigInteger))
    op.create_foreign_key(
        "fk_report_active_extraction",
        "report",
        "extraction",
        ["active_extraction_id", "id"],
        ["id", "report_id"],
    )
    op.create_index("ix_report_active_extraction_id", "report", ["active_extraction_id"])

    op.create_table(
        "behavior",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger, nullable=False),
        sa.Column("report_id", sa.BigInteger, nullable=False),
        sa.Column("ordinal", sa.Integer, nullable=False),
        sa.Column("statement", sa.Text, nullable=False),
        sa.Column("classification", sa.Text, nullable=False),
        sa.Column("confidence", sa.Text, nullable=False),
        sa.Column("uncertainties", JSONB, nullable=False, server_default=EMPTY_ARRAY),
        sa.Column("verified", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("verified_at", TIMESTAMP),
        sa.Column("verified_by_key_prefix", sa.Text),
        sa.PrimaryKeyConstraint("id", name="pk_behavior"),
        extraction_in_same_report("behavior"),
        sa.UniqueConstraint("extraction_id", "ordinal", name="uq_behavior_extraction_id_ordinal"),
        sa.UniqueConstraint("id", "report_id", name="uq_behavior_id_report_id"),
        sa.UniqueConstraint("id", "extraction_id", name="uq_behavior_id_extraction_id"),
        sa.CheckConstraint("ordinal >= 1", name=op.f("ck_behavior_ordinal_positive")),
        sa.CheckConstraint(
            "classification IN ('report_supported', 'inferred')",
            name=op.f("ck_behavior_classification"),
        ),
        sa.CheckConstraint(
            "confidence IN ('low', 'medium', 'high')", name=op.f("ck_behavior_confidence")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(uncertainties) = 'array'",
            name=op.f("ck_behavior_uncertainties_is_array"),
        ),
        sa.CheckConstraint(
            "verified = (verified_at IS NOT NULL)",
            name=op.f("ck_behavior_verified_has_timestamp"),
        ),
    )
    op.create_index("ix_behavior_report_id", "behavior", ["report_id"])

    op.create_table(
        "behavior_source",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("behavior_id", sa.BigInteger, nullable=False),
        sa.Column("report_id", sa.BigInteger, nullable=False),
        *source_location("behavior_source"),
        sa.PrimaryKeyConstraint("id", name="pk_behavior_source"),
        sa.ForeignKeyConstraint(
            ["behavior_id", "report_id"],
            ["behavior.id", "behavior.report_id"],
            name="fk_behavior_source_behavior_id_report_id_behavior",
            ondelete="CASCADE",
        ),
    )
    op.create_index("ix_behavior_source_behavior_id", "behavior_source", ["behavior_id"])
    op.create_index("ix_behavior_source_figure_id", "behavior_source", ["figure_id"])

    op.create_table(
        "technical_detail",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger, nullable=False),
        sa.Column("report_id", sa.BigInteger, nullable=False),
        sa.Column("behavior_id", sa.BigInteger),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("value", sa.Text, nullable=False),
        sa.Column("platform", sa.Text),
        sa.Column("privilege_required", sa.Text),
        *source_location("technical_detail"),
        sa.PrimaryKeyConstraint("id", name="pk_technical_detail"),
        extraction_in_same_report("technical_detail"),
        sa.ForeignKeyConstraint(
            ["behavior_id", "extraction_id"],
            ["behavior.id", "behavior.extraction_id"],
            name="fk_technical_detail_behavior_id_extraction_id_behavior",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "kind IN ('command_line', 'file_path', 'registry_key', 'lolbin', 'service_name',"
            " 'scheduled_task', 'script', 'api_call', 'named_pipe', 'mutex', 'other')",
            name=op.f("ck_technical_detail_kind"),
        ),
    )
    op.create_index(
        "ix_technical_detail_extraction_id_kind", "technical_detail", ["extraction_id", "kind"]
    )
    op.create_index("ix_technical_detail_behavior_id", "technical_detail", ["behavior_id"])
    op.create_index("ix_technical_detail_figure_id", "technical_detail", ["figure_id"])

    op.create_table(
        "entity_mention",
        sa.Column("id", sa.BigInteger, sa.Identity(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger, nullable=False),
        sa.Column("report_id", sa.BigInteger, nullable=False),
        sa.Column("surface_text", sa.Text, nullable=False),
        sa.Column("entity_kind", sa.Text, nullable=False),
        sa.Column("status", sa.Text, nullable=False, server_default="unresolved"),
        sa.Column("candidates", JSONB, nullable=False, server_default=EMPTY_ARRAY),
        *source_location("entity_mention"),
        sa.PrimaryKeyConstraint("id", name="pk_entity_mention"),
        extraction_in_same_report("entity_mention"),
        sa.CheckConstraint(
            "entity_kind IN ('actor', 'tool', 'malware')",
            name=op.f("ck_entity_mention_entity_kind"),
        ),
        sa.CheckConstraint(
            "status IN ('unresolved', 'resolved', 'rejected')",
            name=op.f("ck_entity_mention_status"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(candidates) = 'array'",
            name=op.f("ck_entity_mention_candidates_is_array"),
        ),
    )
    op.create_index("ix_entity_mention_extraction_id", "entity_mention", ["extraction_id"])
    op.create_index("ix_entity_mention_figure_id", "entity_mention", ["figure_id"])
    op.create_index("ix_entity_mention_status", "entity_mention", ["status"])

    # Evidence is never overwritten (design 6.8): a new run adds rows. Only
    # the operator-facing fields stay editable: a behavior's verified flag and
    # a mention's resolution. An extraction's job link can only be nulled, and
    # only by the job's deletion.
    op.execute(
        """
        CREATE FUNCTION extraction_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF (NEW.id, NEW.report_id, NEW.document, NEW.prompt_version, NEW.schema_version, NEW.model_alias, NEW.model_id, NEW.input_tokens, NEW.output_tokens, NEW.created_at)
               IS DISTINCT FROM
               (OLD.id, OLD.report_id, OLD.document, OLD.prompt_version, OLD.schema_version, OLD.model_alias, OLD.model_id, OLD.input_tokens, OLD.output_tokens, OLD.created_at)
               OR (NEW.job_id IS DISTINCT FROM OLD.job_id
                   AND (NEW.job_id IS NOT NULL
                        OR EXISTS (SELECT 1 FROM job WHERE id = OLD.job_id))) THEN
                RAISE EXCEPTION 'extraction rows are immutable'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER extraction_frozen BEFORE UPDATE ON extraction"
        " FOR EACH ROW EXECUTE FUNCTION extraction_frozen()"
    )
    op.execute(
        """
        CREATE FUNCTION behavior_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF (NEW.id, NEW.extraction_id, NEW.report_id, NEW.ordinal, NEW.statement, NEW.classification, NEW.confidence, NEW.uncertainties)
               IS DISTINCT FROM
               (OLD.id, OLD.extraction_id, OLD.report_id, OLD.ordinal, OLD.statement, OLD.classification, OLD.confidence, OLD.uncertainties) THEN
                RAISE EXCEPTION 'behavior content is frozen'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER behavior_frozen BEFORE UPDATE ON behavior"
        " FOR EACH ROW EXECUTE FUNCTION behavior_frozen()"
    )
    op.execute(
        """
        CREATE FUNCTION entity_mention_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF (NEW.id, NEW.extraction_id, NEW.report_id, NEW.surface_text, NEW.entity_kind, NEW.start_line, NEW.end_line, NEW.figure_id)
               IS DISTINCT FROM
               (OLD.id, OLD.extraction_id, OLD.report_id, OLD.surface_text, OLD.entity_kind, OLD.start_line, OLD.end_line, OLD.figure_id) THEN
                RAISE EXCEPTION 'entity_mention content is frozen'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER entity_mention_frozen BEFORE UPDATE ON entity_mention"
        " FOR EACH ROW EXECUTE FUNCTION entity_mention_frozen()"
    )
    op.execute(
        """
        CREATE FUNCTION evidence_row_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME
                USING ERRCODE = 'integrity_constraint_violation';
        END
        $$
        """
    )
    for table in ("behavior_source", "technical_detail"):
        op.execute(
            f"CREATE TRIGGER evidence_row_immutable BEFORE UPDATE ON {table}"
            " FOR EACH ROW EXECUTE FUNCTION evidence_row_immutable()"
        )

    # Evidence rows go only with their report. During a report delete the
    # report row is already gone when the cascade reaches these tables.
    op.execute(
        """
        CREATE FUNCTION evidence_deleted_with_report() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF EXISTS (SELECT 1 FROM report WHERE id = OLD.report_id) THEN
                RAISE EXCEPTION '% rows are deleted only with their report', TG_TABLE_NAME
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN OLD;
        END
        $$
        """
    )
    for table in EVIDENCE_TABLES:
        op.execute(
            f"CREATE TRIGGER evidence_deleted_with_report BEFORE DELETE ON {table}"
            " FOR EACH ROW EXECUTE FUNCTION evidence_deleted_with_report()"
        )


def downgrade() -> None:
    op.drop_table("entity_mention")
    op.drop_table("technical_detail")
    op.drop_table("behavior_source")
    op.drop_table("behavior")
    op.drop_index("ix_report_active_extraction_id", "report")
    op.drop_constraint("fk_report_active_extraction", "report", type_="foreignkey")
    op.drop_column("report", "active_extraction_id")
    op.drop_table("extraction")
    op.drop_constraint("uq_figure_id_report_id", "figure", type_="unique")
    for function in (
        "evidence_deleted_with_report",
        "evidence_row_immutable",
        "entity_mention_frozen",
        "behavior_frozen",
        "extraction_frozen",
    ):
        op.execute(f"DROP FUNCTION {function}()")
