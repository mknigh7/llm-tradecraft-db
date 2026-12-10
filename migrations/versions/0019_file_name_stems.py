"""Full-text columns index a file name's stem beside it: `vssadmin.exe`
parses as one word, and a search for `vssadmin` now finds it too.

Revision ID: 0019
Revises: 0018
"""

from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

# As in `db/models/search.py` when this revision was made.
NAME_WITH_EXTENSION = (
    r"(?<![@])\m([[:alnum:]_-]+(\.[[:alnum:]_-]+)*)\.[[:alpha:]][[:alnum:]]{1,3}\M"
    r"(?![[:alnum:]_/\\?#&=%@:-])"
)

COLUMNS = {
    "report_section": ("english", "coalesce(heading, '') || ' ' || text"),
    "behavior": ("english", "statement"),
    "figure": (
        "english",
        "coalesce(caption, '') || ' ' || coalesce(description, '') || ' ' || coalesce(ocr_text, '')",
    ),
    "technical_detail": ("simple", "value"),
    "entity_mention": ("simple", "surface_text"),
}


def _set(table: str, expression: str) -> None:
    # Postgres 17 rewrites the table and rebuilds its full-text index.
    op.execute(f"ALTER TABLE {table} ALTER COLUMN search_vector SET EXPRESSION AS ({expression})")


def upgrade() -> None:
    for table, (config, text) in COLUMNS.items():
        stemmed = f"regexp_replace({text}, '{NAME_WITH_EXTENSION}', '\\& \\1', 'g')"
        _set(table, f"to_tsvector('{config}', {stemmed})")


def downgrade() -> None:
    for table, (config, text) in COLUMNS.items():
        _set(table, f"to_tsvector('{config}', {text})")
