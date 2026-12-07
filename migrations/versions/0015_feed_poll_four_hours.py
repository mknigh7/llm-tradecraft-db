"""A feed that is given no interval is read every four hours, not every
hour (design 6.12). The feeds that exist keep the interval they have.

Revision ID: 0015
Revises: 0014
"""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("feed", "poll_minutes", server_default=sa.text("240"))


def downgrade() -> None:
    op.alter_column("feed", "poll_minutes", server_default=sa.text("60"))
