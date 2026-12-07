"""The remap job kind (design 8.5).

Revision ID: 0010
Revises: 0009
"""

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

KINDS = (
    "'ingest', 'figure_capture', 'figure_enrichment', 'extraction', 'normalization',"
    " 'technique_mapping', 'entity_resolution', 'quality_scoring', 'indexing',"
    " 'duplicate_detection', 'brief_draft', 'embedding_backfill', 'attack_import'"
)


def upgrade() -> None:
    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(op.f("ck_job_kind"), "job", f"kind IN ({KINDS}, 'attack_remap')")


def downgrade() -> None:
    op.execute("DELETE FROM job WHERE kind = 'attack_remap'")
    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(op.f("ck_job_kind"), "job", f"kind IN ({KINDS})")
