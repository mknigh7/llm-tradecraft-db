"""Entity source: who maintains an entity's name and description.

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "entity",
        sa.Column("source", sa.Text(), server_default="operator", nullable=False),
    )
    op.create_check_constraint(
        op.f("ck_entity_source"), "entity", "source IN ('attack', 'operator')"
    )
    # Rows from before this column existed. Until now only an ATT&CK import
    # could create an entity with an ATT&CK ID: there was no way for an
    # operator to create entities, so none could have been adopted. If such
    # rows were inserted by hand, set their source back to 'operator' after
    # upgrading.
    op.execute("UPDATE entity SET source = 'attack' WHERE attack_id IS NOT NULL")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_entity_source"), "entity", type_="check")
    op.drop_column("entity", "source")
