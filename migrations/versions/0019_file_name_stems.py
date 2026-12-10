"""Full-text columns index the stems of a text's file names after it:
`vssadmin.exe` parses as one word, and a search for `vssadmin` now finds it
too. The text is parsed as it was, so no match is lost.

Revision ID: 0019
Revises: 0018
"""

from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

# A name, then a dot and an extension of two to four letters and digits, the
# first a letter. Not one with a dot or another name's character on either
# side (`agent.exe.config`, `a.b.ps1`), nor the domain of an e-mail address.
FILE_NAME = (
    r"(?<![@.[:alnum:]_-])([[:alnum:]_-]+)\.[[:alpha:]][[:alnum:]]{1,3}"
    r"(?![[:alnum:]_-]|\.[[:alnum:]])"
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
    # The stems of the file names in a text, separated by spaces; '' when
    # there are none, so the column is never null.
    op.execute(
        "CREATE FUNCTION public.file_stems(text) RETURNS text"
        " LANGUAGE sql IMMUTABLE PARALLEL SAFE"
        " RETURN (SELECT coalesce(string_agg(m[1], ' '), '')"
        f" FROM regexp_matches($1, '{FILE_NAME}', 'g') AS m)"
    )
    for table, (config, text) in COLUMNS.items():
        _set(
            table,
            f"to_tsvector('{config}', {text})"
            f" || to_tsvector('{config}', public.file_stems({text}))",
        )


def downgrade() -> None:
    for table, (config, text) in COLUMNS.items():
        _set(table, f"to_tsvector('{config}', {text})")
    op.execute("DROP FUNCTION public.file_stems(text)")
