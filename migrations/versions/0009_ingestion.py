"""Ingestion: request receipts and the draft revision (design 6.10).

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "report",
        sa.Column("draft_revision", sa.Integer(), server_default=sa.text("0"), nullable=False),
    )
    op.create_check_constraint(
        op.f("ck_report_draft_revision_nonnegative"), "report", "draft_revision >= 0"
    )
    op.create_table(
        "request_receipt",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("key_prefix", sa.Text(), nullable=False),
        sa.Column("operation", sa.Text(), nullable=False),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        sa.Column("request_hash", sa.Text(), nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("job_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_request_receipt")),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["report.id"],
            name=op.f("fk_request_receipt_report_id_report"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["job.id"],
            name=op.f("fk_request_receipt_job_id_job"),
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "key_prefix", "operation", "idempotency_key", name="uq_request_receipt_key"
        ),
    )
    op.create_index("ix_request_receipt_report_id", "request_receipt", ["report_id"])
    op.create_index("ix_request_receipt_job_id", "request_receipt", ["job_id"])


def downgrade() -> None:
    op.drop_table("request_receipt")
    op.drop_constraint(op.f("ck_report_draft_revision_nonnegative"), "report", type_="check")
    op.drop_column("report", "draft_revision")
