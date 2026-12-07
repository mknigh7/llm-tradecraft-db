"""Names decided by a model: the policy it is asked by, the names that are
never an entity, and what a mention, an entity and a job need for them
(design 6.4 and 6.13).

Revision ID: 0013
Revises: 0012
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

OLD_KINDS = (
    "'ingest', 'figure_capture', 'figure_enrichment', 'extraction', 'normalization',"
    " 'technique_mapping', 'entity_resolution', 'quality_scoring', 'indexing',"
    " 'duplicate_detection', 'brief_draft', 'embedding_backfill', 'attack_import',"
    " 'attack_remap', 'feed_poll', 'feed_triage'"
)
OLD_SOURCES = "'attack', 'operator'"
# `audit.NAMES_ACTOR`, written out: a migration does not follow the code.
NAMES_ACTOR = "name-decisions"


def _created(name: str) -> sa.Column:
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _refuse_if(query: str, problem: str) -> None:
    if op.get_bind().execute(sa.text(query)).scalar():
        raise RuntimeError(f"cannot migrate: {problem}")


def _sources(table: str, sources: str) -> None:
    op.drop_constraint(op.f(f"ck_{table}_source"), table, type_="check")
    op.create_check_constraint(op.f(f"ck_{table}_source"), table, f"source IN ({sources})")


def upgrade() -> None:
    # No policy is stored here: an operator writes the first one, and until
    # then no model is asked about a name.
    op.create_table(
        "names_policy",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        _created("created_at"),
        sa.Column("created_by", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_names_policy")),
        sa.CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name=op.f("ck_names_policy_sha256_hex")),
    )
    op.create_table(
        "rejected_name",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        _created("created_at"),
        sa.Column("created_by", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_rejected_name")),
        sa.CheckConstraint(
            "kind IN ('actor', 'tool', 'malware')", name=op.f("ck_rejected_name_kind")
        ),
    )
    op.create_index(
        "uq_rejected_name_kind_name",
        "rejected_name",
        ["kind", sa.text("lower(name)")],
        unique=True,
    )

    op.add_column("entity_mention", sa.Column("suggestion", JSONB()))
    op.create_check_constraint(
        op.f("ck_entity_mention_suggestion_is_object"),
        "entity_mention",
        "suggestion IS NULL OR jsonb_typeof(suggestion) = 'object'",
    )
    op.add_column("entity_mention", sa.Column("reopened_at", sa.DateTime(timezone=True)))

    _sources("entity", f"{OLD_SOURCES}, 'model'")
    _sources("entity_alias", f"{OLD_SOURCES}, 'model'")

    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(
        op.f("ck_job_kind"), "job", f"kind IN ({OLD_KINDS}, 'name_decision')"
    )


def downgrade() -> None:
    # The code before this revision knows two sources and shows every
    # decision that carries an actor as an operator's.
    _refuse_if(
        "SELECT EXISTS (SELECT 1 FROM entity WHERE source = 'model')",
        "entities were made from a model's answers; delete them, or give them to an "
        "operator by setting their source",
    )
    _refuse_if(
        "SELECT EXISTS (SELECT 1 FROM entity_alias WHERE source = 'model')",
        "aliases have the source 'model'; set their source to 'operator' first",
    )
    _refuse_if(
        "SELECT EXISTS (SELECT 1 FROM entity_mention"
        f" WHERE resolved_by_key_prefix = '{NAMES_ACTOR}')",
        "names were decided from a model's answers, which the older code would show "
        "as an operator's decisions",
    )
    # Before the old CHECK comes back: it refuses the kind.
    op.execute("DELETE FROM job WHERE kind = 'name_decision'")
    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(op.f("ck_job_kind"), "job", f"kind IN ({OLD_KINDS})")

    _sources("entity_alias", OLD_SOURCES)
    _sources("entity", OLD_SOURCES)

    op.drop_column("entity_mention", "reopened_at")
    op.drop_constraint(
        op.f("ck_entity_mention_suggestion_is_object"), "entity_mention", type_="check"
    )
    op.drop_column("entity_mention", "suggestion")

    op.drop_index("uq_rejected_name_kind_name", table_name="rejected_name")
    op.drop_table("rejected_name")
    op.drop_table("names_policy")
