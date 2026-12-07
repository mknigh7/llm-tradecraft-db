"""Why a technique mapping is flagged for review (design 8.5a).

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Null on mappings flagged before this column existed: which rule
    # flagged them was not recorded.
    op.add_column("behavior_technique", sa.Column("review_reason", sa.Text(), nullable=True))
    op.create_check_constraint(
        op.f("ck_behavior_technique_review_reason"),
        "behavior_technique",
        "review_reason IN ('deprecated', 'revoked', 'merged', 'left_behind')",
    )
    op.create_check_constraint(
        op.f("ck_behavior_technique_reason_only_while_flagged"),
        "behavior_technique",
        "review_reason IS NULL OR needs_review",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_behavior_technique_reason_only_while_flagged"), "behavior_technique", type_="check"
    )
    op.drop_constraint(
        op.f("ck_behavior_technique_review_reason"), "behavior_technique", type_="check"
    )
    op.drop_column("behavior_technique", "review_reason")
