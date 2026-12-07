"""Job runner: claims, delayed retries, payloads, one active job per report.

Revision ID: 0008
Revises: 0007
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

ACTIVE = sa.text("state IN ('queued', 'running')")
QUEUED = sa.text("state = 'queued'")


def _refuse_if(query: str, problem: str) -> None:
    if op.get_bind().execute(sa.text(query)).scalar():
        raise RuntimeError(f"cannot migrate: {problem}")


def upgrade() -> None:
    # Stop every worker and the API before running this. Nothing has
    # written rows these checks would refuse; they are here so that a
    # database changed by hand fails with a reason, not a constraint name.
    _refuse_if(
        "SELECT EXISTS (SELECT 1 FROM job WHERE idempotency_key IS NOT NULL)",
        "jobs have idempotency keys, which this migration would drop (design 6.9)",
    )
    _refuse_if(
        "SELECT EXISTS (SELECT 1 FROM job WHERE state = 'running')",
        "jobs are marked running; no worker existed before this migration, "
        "so set them to 'failed' or 'queued' first",
    )
    _refuse_if(
        "SELECT EXISTS (SELECT 1 FROM job WHERE state = 'queued' AND report_id IS NOT NULL"
        " GROUP BY report_id HAVING count(*) > 1)",
        "a report has more than one queued job",
    )
    _refuse_if(
        "SELECT EXISTS (SELECT 1 FROM job WHERE report_id IS NOT NULL"
        " AND kind IN ('brief_draft', 'embedding_backfill', 'attack_import'))",
        "a brief, backfill, or import job is attached to a report",
    )

    op.drop_constraint("uq_job_kind_idempotency_key", "job", type_="unique")
    op.drop_column("job", "idempotency_key")
    op.add_column(
        "job",
        sa.Column("payload", JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
    )
    op.add_column(
        "job",
        sa.Column(
            "run_after",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.add_column(
        "job",
        sa.Column("lease_token", sa.BigInteger(), server_default=sa.text("0"), nullable=False),
    )
    op.add_column("job", sa.Column("claimed_by", sa.Text()))
    # Existing jobs become claimable in the order they were created.
    op.execute("UPDATE job SET run_after = created_at")

    op.create_check_constraint(op.f("ck_job_lease_token_nonnegative"), "job", "lease_token >= 0")
    op.create_check_constraint(
        op.f("ck_job_running_has_owner"),
        "job",
        "state <> 'running' OR (heartbeat_at IS NOT NULL AND claimed_by IS NOT NULL)",
    )
    op.create_check_constraint(
        op.f("ck_job_reportless_kind"),
        "job",
        "kind NOT IN ('brief_draft', 'embedding_backfill', 'attack_import') OR report_id IS NULL",
    )
    op.create_check_constraint(
        op.f("ck_job_payload_object"), "job", "jsonb_typeof(payload) = 'object'"
    )
    op.create_check_constraint(
        op.f("ck_job_run_metadata_object"), "job", "jsonb_typeof(run_metadata) = 'object'"
    )
    op.create_index("ix_job_claim", "job", ["run_after", "id"], postgresql_where=QUEUED)
    op.create_index(
        "uq_job_report_active", "job", ["report_id"], unique=True, postgresql_where=ACTIVE
    )


def downgrade() -> None:
    op.drop_index("uq_job_report_active", table_name="job", postgresql_where=ACTIVE)
    op.drop_index("ix_job_claim", table_name="job", postgresql_where=QUEUED)
    op.drop_constraint(op.f("ck_job_run_metadata_object"), "job", type_="check")
    op.drop_constraint(op.f("ck_job_payload_object"), "job", type_="check")
    op.drop_constraint(op.f("ck_job_reportless_kind"), "job", type_="check")
    op.drop_constraint(op.f("ck_job_running_has_owner"), "job", type_="check")
    op.drop_constraint(op.f("ck_job_lease_token_nonnegative"), "job", type_="check")
    op.drop_column("job", "claimed_by")
    op.drop_column("job", "lease_token")
    op.drop_column("job", "run_after")
    op.drop_column("job", "payload")
    op.add_column("job", sa.Column("idempotency_key", sa.Text()))
    op.create_unique_constraint("uq_job_kind_idempotency_key", "job", ["kind", "idempotency_key"])
