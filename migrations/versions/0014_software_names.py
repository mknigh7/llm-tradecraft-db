"""Tool and malware as one set of names for matching: a mention records
the kind of the entity it was resolved to, which may differ from the kind
the report gave the name only as tool and malware do (design 5.2a and
6.13).

Revision ID: 0014
Revises: 0013
"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None

FITS = (
    "resolved_kind IS NULL OR resolved_kind = entity_kind"
    " OR (resolved_kind IN ('tool', 'malware') AND entity_kind IN ('tool', 'malware'))"
)


def upgrade() -> None:
    op.add_column("entity_mention", sa.Column("resolved_kind", sa.Text(), nullable=True))
    op.execute("UPDATE entity_mention SET resolved_kind = entity_kind WHERE entity_id IS NOT NULL")
    op.drop_constraint("fk_entity_mention_entity", "entity_mention", type_="foreignkey")
    op.create_foreign_key(
        "fk_entity_mention_entity",
        "entity_mention",
        "entity",
        ["entity_id", "resolved_kind"],
        ["id", "kind"],
    )
    op.create_check_constraint(
        op.f("ck_entity_mention_resolved_kind_with_entity"),
        "entity_mention",
        "(resolved_kind IS NULL) = (entity_id IS NULL)",
    )
    op.create_check_constraint(op.f("ck_entity_mention_resolved_kind_fits"), "entity_mention", FITS)


def downgrade() -> None:
    # The code before this revision takes a mention's entity to be of the
    # kind the report gave the name, and the old foreign key says so.
    if (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT EXISTS (SELECT 1 FROM entity_mention"
                " WHERE resolved_kind IS DISTINCT FROM entity_kind AND entity_id IS NOT NULL)"
            )
        )
        .scalar()
    ):
        raise RuntimeError(
            "cannot migrate: names are resolved to an entity of the other software kind "
            "(a tool name to malware, or the reverse); reopen them first"
        )
    op.drop_constraint(
        op.f("ck_entity_mention_resolved_kind_fits"), "entity_mention", type_="check"
    )
    op.drop_constraint(
        op.f("ck_entity_mention_resolved_kind_with_entity"), "entity_mention", type_="check"
    )
    op.drop_constraint("fk_entity_mention_entity", "entity_mention", type_="foreignkey")
    op.create_foreign_key(
        "fk_entity_mention_entity",
        "entity_mention",
        "entity",
        ["entity_id", "entity_kind"],
        ["id", "kind"],
    )
    op.drop_column("entity_mention", "resolved_kind")
