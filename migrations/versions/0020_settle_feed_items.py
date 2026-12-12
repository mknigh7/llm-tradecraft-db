"""Repair triage items left waiting while the scheduler was off.

Revision ID: 0020
Revises: 0019
"""

from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        UPDATE feed_item AS item
        SET state = 'failed',
            error = CASE WHEN job.state = 'cancelled' THEN 'cancelled: The job was cancelled.'
                         ELSE coalesce(nullif(job.error, ''),
                                       'internal: The job failed with an unexpected error.')
                    END
        FROM job
        WHERE item.state = 'triaging' AND item.triage_job_id = job.id
          AND job.kind = 'feed_triage' AND job.state IN ('failed', 'cancelled')
    """)


def downgrade() -> None:
    # Older versions also accept failed items. A repair must not strand them again.
    pass
