"""Reference data and mappings.

ATT&CK versions and techniques, entities and aliases, procedures, actions,
mapping runs, and the link tables from evidence to all of them. Entity
mentions gain their link to a canonical entity.

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "action",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("external_id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_action")),
        sa.UniqueConstraint("external_id", name=op.f("uq_action_external_id")),
    )
    op.create_table(
        "entity",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("attack_id", sa.Text(), nullable=True),
        sa.Column("tool_kind", sa.Text(), nullable=True),
        sa.Column("reproducibility_notes", sa.Text(), nullable=True),
        sa.Column("created_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("kind IN ('actor', 'tool', 'malware')", name=op.f("ck_entity_kind")),
        sa.CheckConstraint(
            "tool_kind IN ('open_source', 'commercial', 'custom', 'lolbin')",
            name=op.f("ck_entity_tool_kind"),
        ),
        sa.CheckConstraint(
            "tool_kind IS NULL OR kind = 'tool'", name=op.f("ck_entity_tool_kind_only_for_tools")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_entity")),
        sa.UniqueConstraint("id", "kind", name=op.f("uq_entity_id_kind")),
    )
    op.create_index(
        "uq_entity_kind_name", "entity", ["kind", sa.literal_column("lower(name)")], unique=True
    )
    op.create_table(
        "procedure",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("technique_attack_id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("platform", sa.Text(), nullable=True),
        sa.Column("created_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "technique_attack_id ~ '^T[0-9]{4}(\\.[0-9]{3})?$'",
            name=op.f("ck_procedure_technique_attack_id_format"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_procedure")),
    )
    op.create_index(
        "uq_procedure_technique_name",
        "procedure",
        ["technique_attack_id", sa.literal_column("lower(name)")],
        unique=True,
    )
    op.create_table(
        "entity_alias",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("entity_id", sa.BigInteger(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("alias", sa.Text(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("source IN ('attack', 'operator')", name=op.f("ck_entity_alias_source")),
        sa.ForeignKeyConstraint(
            ["entity_id", "kind"],
            ["entity.id", "entity.kind"],
            name="fk_entity_alias_entity",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_entity_alias")),
    )
    op.create_index("ix_entity_alias_entity_id", "entity_alias", ["entity_id"], unique=False)
    op.create_index(
        "uq_entity_alias_kind_alias",
        "entity_alias",
        ["kind", sa.literal_column("lower(alias)")],
        unique=True,
    )
    op.create_table(
        "procedure_action",
        sa.Column("procedure_id", sa.BigInteger(), nullable=False),
        sa.Column("action_id", sa.BigInteger(), nullable=False),
        sa.Column("asserted_by_key_prefix", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["action_id"],
            ["action.id"],
            name=op.f("fk_procedure_action_action_id_action"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["procedure_id"],
            ["procedure.id"],
            name=op.f("fk_procedure_action_procedure_id_procedure"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("procedure_id", "action_id", name=op.f("pk_procedure_action")),
    )
    op.create_index(
        op.f("ix_procedure_action_action_id"), "procedure_action", ["action_id"], unique=False
    )
    op.create_table(
        "attack_version",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("version", sa.Text(), nullable=False),
        sa.Column("released_on", sa.Date(), nullable=True),
        sa.Column("is_current", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("import_job_id", sa.BigInteger(), nullable=True),
        sa.Column(
            "imported_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["import_job_id"],
            ["job.id"],
            name=op.f("fk_attack_version_import_job_id_job"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_attack_version")),
        sa.UniqueConstraint("version", name=op.f("uq_attack_version_version")),
    )
    op.create_index(
        op.f("ix_attack_version_import_job_id"), "attack_version", ["import_job_id"], unique=False
    )
    op.create_index(
        "uq_attack_version_current",
        "attack_version",
        ["is_current"],
        unique=True,
        postgresql_where=sa.text("is_current"),
    )
    op.create_table(
        "mapping_run",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("job_id", sa.BigInteger(), nullable=True),
        sa.Column("attack_version_id", sa.BigInteger(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("prompt_version", sa.Text(), nullable=True),
        sa.Column("model_alias", sa.Text(), nullable=True),
        sa.Column("model_id", sa.Text(), nullable=True),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kind <> 'model' OR (prompt_version IS NOT NULL AND model_alias IS NOT NULL AND model_id IS NOT NULL)",
            name=op.f("ck_mapping_run_model_run_records_model"),
        ),
        sa.CheckConstraint("kind IN ('model', 'upgrade_remap')", name=op.f("ck_mapping_run_kind")),
        sa.CheckConstraint(
            "input_tokens >= 0 AND output_tokens >= 0",
            name=op.f("ck_mapping_run_tokens_nonnegative"),
        ),
        sa.ForeignKeyConstraint(
            ["attack_version_id"],
            ["attack_version.id"],
            name=op.f("fk_mapping_run_attack_version_id_attack_version"),
        ),
        sa.ForeignKeyConstraint(
            ["extraction_id", "report_id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_mapping_run_extraction",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"], ["job.id"], name=op.f("fk_mapping_run_job_id_job"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mapping_run")),
        sa.UniqueConstraint(
            "id",
            "extraction_id",
            "attack_version_id",
            name=op.f("uq_mapping_run_id_extraction_id_attack_version_id"),
        ),
    )
    op.create_index(
        op.f("ix_mapping_run_attack_version_id"), "mapping_run", ["attack_version_id"], unique=False
    )
    op.create_index("ix_mapping_run_extraction_id", "mapping_run", ["extraction_id"], unique=False)
    op.create_index(op.f("ix_mapping_run_job_id"), "mapping_run", ["job_id"], unique=False)
    op.create_table(
        "technique",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("attack_version_id", sa.BigInteger(), nullable=False),
        sa.Column("attack_id", sa.Text(), nullable=False),
        sa.Column("stix_id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "tactics", sa.ARRAY(sa.Text()), server_default=sa.text("'{}'::text[]"), nullable=False
        ),
        sa.Column(
            "platforms", sa.ARRAY(sa.Text()), server_default=sa.text("'{}'::text[]"), nullable=False
        ),
        sa.Column(
            "data_sources",
            sa.ARRAY(sa.Text()),
            server_default=sa.text("'{}'::text[]"),
            nullable=False,
        ),
        sa.Column("detection", sa.Text(), nullable=True),
        sa.Column("url", sa.Text(), nullable=True),
        sa.Column("parent_id", sa.BigInteger(), nullable=True),
        sa.Column("deprecated", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("revoked", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("revoked_by_id", sa.BigInteger(), nullable=True),
        sa.CheckConstraint(
            "(parent_id IS NOT NULL) = (position('.' in attack_id) > 0)",
            name=op.f("ck_technique_parent_iff_sub"),
        ),
        sa.CheckConstraint(
            "attack_id ~ '^T[0-9]{4}(\\.[0-9]{3})?$'", name=op.f("ck_technique_attack_id_format")
        ),
        sa.CheckConstraint(
            "revoked_by_id IS NULL OR revoked", name=op.f("ck_technique_revoked_by_implies_revoked")
        ),
        sa.ForeignKeyConstraint(
            ["attack_version_id"],
            ["attack_version.id"],
            name=op.f("fk_technique_attack_version_id_attack_version"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["parent_id", "attack_version_id"],
            ["technique.id", "technique.attack_version_id"],
            name="fk_technique_parent",
        ),
        sa.ForeignKeyConstraint(
            ["revoked_by_id", "attack_version_id"],
            ["technique.id", "technique.attack_version_id"],
            name="fk_technique_revoked_by",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_technique")),
        sa.UniqueConstraint(
            "attack_version_id", "attack_id", name=op.f("uq_technique_attack_version_id_attack_id")
        ),
        sa.UniqueConstraint(
            "id", "attack_version_id", name=op.f("uq_technique_id_attack_version_id")
        ),
    )
    op.create_index("ix_technique_attack_id", "technique", ["attack_id"], unique=False)
    op.create_index("ix_technique_parent_id", "technique", ["parent_id"], unique=False)
    op.create_index("ix_technique_revoked_by_id", "technique", ["revoked_by_id"], unique=False)
    op.create_table(
        "behavior_procedure",
        sa.Column("behavior_id", sa.BigInteger(), nullable=False),
        sa.Column("procedure_id", sa.BigInteger(), nullable=False),
        sa.Column("asserted_by_key_prefix", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["behavior_id"],
            ["behavior.id"],
            name=op.f("fk_behavior_procedure_behavior_id_behavior"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["procedure_id"],
            ["procedure.id"],
            name=op.f("fk_behavior_procedure_procedure_id_procedure"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("behavior_id", "procedure_id", name=op.f("pk_behavior_procedure")),
    )
    op.create_index(
        op.f("ix_behavior_procedure_procedure_id"),
        "behavior_procedure",
        ["procedure_id"],
        unique=False,
    )
    op.create_table(
        "behavior_technique",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("behavior_id", sa.BigInteger(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.Column("mapping_run_id", sa.BigInteger(), nullable=False),
        sa.Column("attack_version_id", sa.BigInteger(), nullable=False),
        sa.Column("technique_id", sa.BigInteger(), nullable=False),
        sa.Column("classification", sa.Text(), nullable=False),
        sa.Column("confidence", sa.Text(), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("needs_review", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("remapped_from_id", sa.BigInteger(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "classification IN ('supported', 'inferred')",
            name=op.f("ck_behavior_technique_classification"),
        ),
        sa.CheckConstraint(
            "confidence IN ('low', 'medium', 'high')", name=op.f("ck_behavior_technique_confidence")
        ),
        sa.ForeignKeyConstraint(
            ["behavior_id", "extraction_id"],
            ["behavior.id", "behavior.extraction_id"],
            name="fk_behavior_technique_behavior",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["mapping_run_id", "extraction_id", "attack_version_id"],
            ["mapping_run.id", "mapping_run.extraction_id", "mapping_run.attack_version_id"],
            name="fk_behavior_technique_run",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("id", "behavior_id", name=op.f("uq_behavior_technique_id_behavior_id")),
        # A remap replaces a mapping of the same behavior. Deferred, because
        # deleting a report removes both rows through separate cascade paths.
        sa.ForeignKeyConstraint(
            ["remapped_from_id", "behavior_id"],
            ["behavior_technique.id", "behavior_technique.behavior_id"],
            name="fk_behavior_technique_remapped_from",
            deferrable=True,
            initially="DEFERRED",
        ),
        sa.CheckConstraint(
            "remapped_from_id <> id", name=op.f("ck_behavior_technique_not_remapped_from_itself")
        ),
        sa.ForeignKeyConstraint(
            ["technique_id", "attack_version_id"],
            ["technique.id", "technique.attack_version_id"],
            name="fk_behavior_technique_technique",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_behavior_technique")),
        sa.UniqueConstraint(
            "mapping_run_id",
            "behavior_id",
            "technique_id",
            name=op.f("uq_behavior_technique_mapping_run_id_behavior_id_technique_id"),
        ),
    )
    op.create_index(
        "ix_behavior_technique_remapped_from_id",
        "behavior_technique",
        ["remapped_from_id"],
        unique=False,
    )
    op.create_index(
        "ix_behavior_technique_technique_id", "behavior_technique", ["technique_id"], unique=False
    )
    op.create_index(
        "uq_behavior_technique_active",
        "behavior_technique",
        ["behavior_id", "technique_id"],
        unique=True,
        postgresql_where=sa.text("is_active"),
    )
    op.add_column("entity_mention", sa.Column("entity_id", sa.BigInteger(), nullable=True))
    op.add_column(
        "entity_mention", sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("entity_mention", sa.Column("resolved_by_key_prefix", sa.Text(), nullable=True))
    op.create_index("ix_entity_mention_entity_id", "entity_mention", ["entity_id"], unique=False)
    op.create_unique_constraint(
        op.f("uq_entity_mention_id_report_id_entity_id"),
        "entity_mention",
        ["id", "report_id", "entity_id"],
    )
    op.create_foreign_key(
        "fk_entity_mention_entity",
        "entity_mention",
        "entity",
        ["entity_id", "entity_kind"],
        ["id", "kind"],
    )
    op.create_check_constraint(
        op.f("ck_entity_mention_resolved_has_entity"),
        "entity_mention",
        "(status = 'resolved') = (entity_id IS NOT NULL)",
    )
    op.create_unique_constraint(
        op.f("uq_entity_mention_id_extraction_id_entity_id"),
        "entity_mention",
        ["id", "extraction_id", "entity_id"],
    )
    op.create_table(
        "behavior_tool",
        sa.Column("behavior_id", sa.BigInteger(), nullable=False),
        sa.Column("entity_id", sa.BigInteger(), nullable=False),
        sa.Column("extraction_id", sa.BigInteger(), nullable=False),
        sa.Column("entity_kind", sa.Text(), server_default="tool", nullable=False),
        sa.Column("mention_id", sa.BigInteger(), nullable=True),
        sa.Column("asserted_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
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
        # The mention must be in the behavior's extraction and resolved to this tool.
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
    op.create_table(
        "report_entity",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("entity_id", sa.BigInteger(), nullable=False),
        sa.Column("mention_id", sa.BigInteger(), nullable=True),
        sa.Column("confidence", sa.Text(), nullable=True),
        sa.Column("asserted_by_key_prefix", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "confidence IN ('low', 'medium', 'high')", name=op.f("ck_report_entity_confidence")
        ),
        sa.CheckConstraint(
            "mention_id IS NOT NULL OR asserted_by_key_prefix IS NOT NULL",
            name=op.f("ck_report_entity_has_provenance"),
        ),
        sa.ForeignKeyConstraint(
            ["entity_id"], ["entity.id"], name=op.f("fk_report_entity_entity_id_entity")
        ),
        sa.ForeignKeyConstraint(
            ["mention_id", "report_id", "entity_id"],
            ["entity_mention.id", "entity_mention.report_id", "entity_mention.entity_id"],
            name="fk_report_entity_mention",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["report.id"],
            name=op.f("fk_report_entity_report_id_report"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_report_entity")),
        sa.UniqueConstraint("mention_id", name=op.f("uq_report_entity_mention_id")),
    )
    op.create_index("ix_report_entity_entity_id", "report_entity", ["entity_id"], unique=False)
    op.create_index("ix_report_entity_report_id", "report_entity", ["report_id"], unique=False)
    op.create_index(
        "uq_report_entity_operator_link",
        "report_entity",
        ["report_id", "entity_id"],
        unique=True,
        postgresql_where=sa.text("mention_id IS NULL"),
    )


def downgrade() -> None:
    op.drop_index(
        "uq_report_entity_operator_link",
        table_name="report_entity",
        postgresql_where=sa.text("mention_id IS NULL"),
    )
    op.drop_index("ix_report_entity_report_id", table_name="report_entity")
    op.drop_index("ix_report_entity_entity_id", table_name="report_entity")
    op.drop_table("report_entity")
    op.drop_table("behavior_tool")
    op.drop_constraint(
        op.f("uq_entity_mention_id_extraction_id_entity_id"), "entity_mention", type_="unique"
    )
    op.drop_constraint(
        op.f("ck_entity_mention_resolved_has_entity"), "entity_mention", type_="check"
    )
    op.drop_constraint("fk_entity_mention_entity", "entity_mention", type_="foreignkey")
    op.drop_constraint(
        op.f("uq_entity_mention_id_report_id_entity_id"), "entity_mention", type_="unique"
    )
    op.drop_index("ix_entity_mention_entity_id", table_name="entity_mention")
    op.drop_column("entity_mention", "resolved_by_key_prefix")
    op.drop_column("entity_mention", "resolved_at")
    op.drop_column("entity_mention", "entity_id")
    op.drop_index(
        "uq_behavior_technique_active",
        table_name="behavior_technique",
        postgresql_where=sa.text("is_active"),
    )
    op.drop_index("ix_behavior_technique_technique_id", table_name="behavior_technique")
    op.drop_index("ix_behavior_technique_remapped_from_id", table_name="behavior_technique")
    op.drop_table("behavior_technique")
    op.drop_index(op.f("ix_behavior_procedure_procedure_id"), table_name="behavior_procedure")
    op.drop_table("behavior_procedure")
    op.drop_index("ix_technique_revoked_by_id", table_name="technique")
    op.drop_index("ix_technique_parent_id", table_name="technique")
    op.drop_index("ix_technique_attack_id", table_name="technique")
    op.drop_table("technique")
    op.drop_index(op.f("ix_mapping_run_job_id"), table_name="mapping_run")
    op.drop_index("ix_mapping_run_extraction_id", table_name="mapping_run")
    op.drop_index(op.f("ix_mapping_run_attack_version_id"), table_name="mapping_run")
    op.drop_table("mapping_run")
    op.drop_index(
        "uq_attack_version_current",
        table_name="attack_version",
        postgresql_where=sa.text("is_current"),
    )
    op.drop_index(op.f("ix_attack_version_import_job_id"), table_name="attack_version")
    op.drop_table("attack_version")
    op.drop_index(op.f("ix_procedure_action_action_id"), table_name="procedure_action")
    op.drop_table("procedure_action")
    op.drop_index("uq_entity_alias_kind_alias", table_name="entity_alias")
    op.drop_index("ix_entity_alias_entity_id", table_name="entity_alias")
    op.drop_table("entity_alias")
    op.drop_index("uq_procedure_technique_name", table_name="procedure")
    op.drop_table("procedure")
    op.drop_index("uq_entity_kind_name", table_name="entity")
    op.drop_table("entity")
    op.drop_table("action")
