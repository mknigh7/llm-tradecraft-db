"""Curation: cluster, tags, campaigns, briefs.

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "cluster",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cluster")),
    )
    op.create_index("uq_cluster_name", "cluster", [sa.literal_column("lower(name)")], unique=True)
    op.create_table(
        "emulation_campaign",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("objective", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), server_default="planned", nullable=False),
        sa.Column("created_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('planned', 'active', 'completed', 'cancelled')",
            name=op.f("ck_emulation_campaign_status"),
        ),
        sa.CheckConstraint(
            "period_end >= period_start", name=op.f("ck_emulation_campaign_period_ordered")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_emulation_campaign")),
    )
    op.create_index(
        "uq_emulation_campaign_name",
        "emulation_campaign",
        [sa.literal_column("lower(name)")],
        unique=True,
    )
    op.create_table(
        "tag",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("value", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("key <> 'campaign'", name=op.f("ck_tag_no_campaign_namespace")),
        sa.CheckConstraint("key ~ '^[a-z0-9][a-z0-9_-]*$'", name=op.f("ck_tag_key_format")),
        sa.CheckConstraint("value <> ''", name=op.f("ck_tag_value_not_empty")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_tag")),
        sa.UniqueConstraint(
            "key", "value", name=op.f("uq_tag_key_value"), postgresql_nulls_not_distinct=True
        ),
    )
    op.create_table(
        "campaign_report",
        sa.Column("campaign_id", sa.BigInteger(), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("linked_by_key_prefix", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["campaign_id"],
            ["emulation_campaign.id"],
            name=op.f("fk_campaign_report_campaign_id_emulation_campaign"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["report.id"],
            name=op.f("fk_campaign_report_report_id_report"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("campaign_id", "report_id", name=op.f("pk_campaign_report")),
    )
    op.create_index(
        op.f("ix_campaign_report_report_id"), "campaign_report", ["report_id"], unique=False
    )
    op.create_table(
        "report_tag",
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("tag_id", sa.BigInteger(), nullable=False),
        sa.Column("applied_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["report.id"],
            name=op.f("fk_report_tag_report_id_report"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["tag_id"], ["tag.id"], name=op.f("fk_report_tag_tag_id_tag"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("report_id", "tag_id", name=op.f("pk_report_tag")),
    )
    op.create_index(op.f("ix_report_tag_tag_id"), "report_tag", ["tag_id"], unique=False)
    op.create_table(
        "brief",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("campaign_id", sa.BigInteger(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("content", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("prompt_version", sa.Text(), nullable=False),
        sa.Column("model_alias", sa.Text(), nullable=False),
        sa.Column("model_id", sa.Text(), nullable=False),
        sa.Column("job_id", sa.BigInteger(), nullable=True),
        sa.Column("created_by_key_prefix", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("version >= 1", name=op.f("ck_brief_version_positive")),
        sa.ForeignKeyConstraint(
            ["campaign_id"],
            ["emulation_campaign.id"],
            name=op.f("fk_brief_campaign_id_emulation_campaign"),
        ),
        sa.ForeignKeyConstraint(
            ["job_id"], ["job.id"], name=op.f("fk_brief_job_id_job"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_brief")),
        sa.UniqueConstraint("campaign_id", "version", name=op.f("uq_brief_campaign_id_version")),
    )
    op.create_index(op.f("ix_brief_job_id"), "brief", ["job_id"], unique=False)
    op.create_table(
        "brief_source",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("brief_id", sa.BigInteger(), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=True),
        sa.Column("report_id_snapshot", sa.BigInteger(), nullable=False),
        sa.Column("report_title", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "report_id IS NULL OR report_id = report_id_snapshot",
            name=op.f("ck_brief_source_snapshot_matches"),
        ),
        sa.ForeignKeyConstraint(
            ["brief_id"],
            ["brief.id"],
            name=op.f("fk_brief_source_brief_id_brief"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["report.id"],
            name=op.f("fk_brief_source_report_id_report"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_brief_source")),
        sa.UniqueConstraint("brief_id", "id", name=op.f("uq_brief_source_brief_id_id")),
        sa.UniqueConstraint(
            "brief_id",
            "report_id_snapshot",
            name=op.f("uq_brief_source_brief_id_report_id_snapshot"),
        ),
    )
    op.create_index(op.f("ix_brief_source_report_id"), "brief_source", ["report_id"], unique=False)
    op.create_table(
        "brief_tag",
        sa.Column("brief_id", sa.BigInteger(), nullable=False),
        sa.Column("tag_id", sa.BigInteger(), nullable=False),
        sa.Column("applied_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["brief_id"], ["brief.id"], name=op.f("fk_brief_tag_brief_id_brief"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["tag_id"], ["tag.id"], name=op.f("fk_brief_tag_tag_id_tag"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("brief_id", "tag_id", name=op.f("pk_brief_tag")),
    )
    op.create_index(op.f("ix_brief_tag_tag_id"), "brief_tag", ["tag_id"], unique=False)
    op.create_table(
        "figure_tag",
        sa.Column("figure_id", sa.BigInteger(), nullable=False),
        sa.Column("tag_id", sa.BigInteger(), nullable=False),
        sa.Column("applied_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["figure_id"],
            ["figure.id"],
            name=op.f("fk_figure_tag_figure_id_figure"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["tag_id"], ["tag.id"], name=op.f("fk_figure_tag_tag_id_tag"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("figure_id", "tag_id", name=op.f("pk_figure_tag")),
    )
    op.create_index(op.f("ix_figure_tag_tag_id"), "figure_tag", ["tag_id"], unique=False)
    op.create_table(
        "behavior_tag",
        sa.Column("behavior_id", sa.BigInteger(), nullable=False),
        sa.Column("tag_id", sa.BigInteger(), nullable=False),
        sa.Column("applied_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["behavior_id"],
            ["behavior.id"],
            name=op.f("fk_behavior_tag_behavior_id_behavior"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["tag_id"], ["tag.id"], name=op.f("fk_behavior_tag_tag_id_tag"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("behavior_id", "tag_id", name=op.f("pk_behavior_tag")),
    )
    op.create_index(op.f("ix_behavior_tag_tag_id"), "behavior_tag", ["tag_id"], unique=False)
    op.create_table(
        "brief_behavior",
        sa.Column("brief_id", sa.BigInteger(), nullable=False),
        sa.Column("behavior_id_snapshot", sa.BigInteger(), nullable=False),
        sa.Column("behavior_id", sa.BigInteger(), nullable=True),
        sa.Column("brief_source_id", sa.BigInteger(), nullable=False),
        sa.CheckConstraint(
            "behavior_id IS NULL OR behavior_id = behavior_id_snapshot",
            name=op.f("ck_brief_behavior_snapshot_matches"),
        ),
        sa.ForeignKeyConstraint(
            ["behavior_id"],
            ["behavior.id"],
            name=op.f("fk_brief_behavior_behavior_id_behavior"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["brief_id", "brief_source_id"],
            ["brief_source.brief_id", "brief_source.id"],
            name="fk_brief_behavior_source",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["brief_id"],
            ["brief.id"],
            name=op.f("fk_brief_behavior_brief_id_brief"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("brief_id", "behavior_id_snapshot", name=op.f("pk_brief_behavior")),
    )
    op.create_index(
        op.f("ix_brief_behavior_behavior_id"), "brief_behavior", ["behavior_id"], unique=False
    )
    op.create_index(
        "ix_brief_behavior_brief_id_brief_source_id",
        "brief_behavior",
        ["brief_id", "brief_source_id"],
        unique=False,
    )
    op.create_table(
        "campaign_behavior",
        sa.Column("campaign_id", sa.BigInteger(), nullable=False),
        sa.Column("behavior_id", sa.BigInteger(), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("linked_by_key_prefix", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["behavior_id", "report_id"],
            ["behavior.id", "behavior.report_id"],
            name="fk_campaign_behavior_behavior",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["campaign_id", "report_id"],
            ["campaign_report.campaign_id", "campaign_report.report_id"],
            name="fk_campaign_behavior_campaign_report",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("campaign_id", "behavior_id", name=op.f("pk_campaign_behavior")),
    )
    op.create_index(
        "ix_campaign_behavior_behavior_id", "campaign_behavior", ["behavior_id"], unique=False
    )
    op.create_index(
        "ix_campaign_behavior_campaign_id_report_id",
        "campaign_behavior",
        ["campaign_id", "report_id"],
        unique=False,
    )
    op.add_column("report", sa.Column("cluster_id", sa.BigInteger(), nullable=True))
    op.create_index(op.f("ix_report_cluster_id"), "report", ["cluster_id"], unique=False)
    op.create_foreign_key(
        op.f("fk_report_cluster_id_cluster"),
        "report",
        "cluster",
        ["cluster_id"],
        ["id"],
        ondelete="SET NULL",
    )
    # Briefs are never overwritten. A brief can be deleted, but not changed.
    # Its job link can only be nulled, and only by the job's deletion.
    op.execute(
        """
        CREATE FUNCTION brief_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF (NEW.id, NEW.campaign_id, NEW.version, NEW.content, NEW.prompt_version, NEW.model_alias, NEW.model_id, NEW.created_by_key_prefix, NEW.created_at)
               IS DISTINCT FROM
               (OLD.id, OLD.campaign_id, OLD.version, OLD.content, OLD.prompt_version, OLD.model_alias, OLD.model_id, OLD.created_by_key_prefix, OLD.created_at)
               OR (NEW.job_id IS DISTINCT FROM OLD.job_id
                   AND (NEW.job_id IS NOT NULL
                        OR EXISTS (SELECT 1 FROM job WHERE id = OLD.job_id))) THEN
                RAISE EXCEPTION 'brief rows are immutable'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER brief_immutable BEFORE UPDATE ON brief"
        " FOR EACH ROW EXECUTE FUNCTION brief_immutable()"
    )
    # A brief's sources and behavior references are frozen with it. The live
    # link must be set on insert. Afterwards it can only be nulled, and only
    # by the deletion of the report or behavior it points at. Rows go away
    # only when their brief is deleted.
    op.execute(
        """
        CREATE FUNCTION brief_source_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_OP = 'INSERT' THEN
                IF NEW.report_id IS NULL THEN
                    RAISE EXCEPTION 'brief_source must reference a live report when created'
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
                RETURN NEW;
            ELSIF TG_OP = 'DELETE' THEN
                IF EXISTS (SELECT 1 FROM brief WHERE id = OLD.brief_id) THEN
                    RAISE EXCEPTION 'brief_source rows are deleted only with their brief'
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
                RETURN OLD;
            ELSIF (NEW.id, NEW.brief_id, NEW.report_id_snapshot, NEW.report_title)
               IS DISTINCT FROM
               (OLD.id, OLD.brief_id, OLD.report_id_snapshot, OLD.report_title)
               OR (NEW.report_id IS DISTINCT FROM OLD.report_id
                   AND (NEW.report_id IS NOT NULL
                        OR EXISTS (SELECT 1 FROM report WHERE id = OLD.report_id))) THEN
                RAISE EXCEPTION 'brief_source rows are immutable'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER brief_source_frozen BEFORE INSERT OR UPDATE OR DELETE ON brief_source"
        " FOR EACH ROW EXECUTE FUNCTION brief_source_frozen()"
    )
    op.execute(
        """
        CREATE FUNCTION brief_behavior_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_OP = 'INSERT' THEN
                IF NEW.behavior_id IS NULL THEN
                    RAISE EXCEPTION 'brief_behavior must reference a live behavior when created'
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
                RETURN NEW;
            ELSIF TG_OP = 'DELETE' THEN
                IF EXISTS (SELECT 1 FROM brief WHERE id = OLD.brief_id) THEN
                    RAISE EXCEPTION 'brief_behavior rows are deleted only with their brief'
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
                RETURN OLD;
            ELSIF (NEW.brief_id, NEW.behavior_id_snapshot, NEW.brief_source_id)
               IS DISTINCT FROM
               (OLD.brief_id, OLD.behavior_id_snapshot, OLD.brief_source_id)
               OR (NEW.behavior_id IS DISTINCT FROM OLD.behavior_id
                   AND (NEW.behavior_id IS NOT NULL
                        OR EXISTS (SELECT 1 FROM behavior WHERE id = OLD.behavior_id))) THEN
                RAISE EXCEPTION 'brief_behavior rows are immutable'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER brief_behavior_frozen BEFORE INSERT OR UPDATE OR DELETE ON brief_behavior"
        " FOR EACH ROW EXECUTE FUNCTION brief_behavior_frozen()"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("fk_report_cluster_id_cluster"), "report", type_="foreignkey")
    op.drop_index(op.f("ix_report_cluster_id"), table_name="report")
    op.drop_column("report", "cluster_id")
    op.drop_index("ix_campaign_behavior_campaign_id_report_id", table_name="campaign_behavior")
    op.drop_index("ix_campaign_behavior_behavior_id", table_name="campaign_behavior")
    op.drop_table("campaign_behavior")
    op.drop_index("ix_brief_behavior_brief_id_brief_source_id", table_name="brief_behavior")
    op.drop_index(op.f("ix_brief_behavior_behavior_id"), table_name="brief_behavior")
    op.drop_table("brief_behavior")
    op.drop_index(op.f("ix_behavior_tag_tag_id"), table_name="behavior_tag")
    op.drop_table("behavior_tag")
    op.drop_index(op.f("ix_figure_tag_tag_id"), table_name="figure_tag")
    op.drop_table("figure_tag")
    op.drop_index(op.f("ix_brief_tag_tag_id"), table_name="brief_tag")
    op.drop_table("brief_tag")
    op.drop_index(op.f("ix_brief_source_report_id"), table_name="brief_source")
    op.drop_table("brief_source")
    op.drop_index(op.f("ix_brief_job_id"), table_name="brief")
    op.drop_table("brief")
    op.drop_index(op.f("ix_report_tag_tag_id"), table_name="report_tag")
    op.drop_table("report_tag")
    op.drop_index(op.f("ix_campaign_report_report_id"), table_name="campaign_report")
    op.drop_table("campaign_report")
    op.drop_table("tag")
    op.drop_index("uq_emulation_campaign_name", table_name="emulation_campaign")
    op.drop_table("emulation_campaign")
    op.drop_index("uq_cluster_name", table_name="cluster")
    op.drop_table("cluster")
    op.execute("DROP FUNCTION brief_behavior_frozen()")
    op.execute("DROP FUNCTION brief_source_frozen()")
    op.execute("DROP FUNCTION brief_immutable()")
