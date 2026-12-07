"""Vector index for Cohere Embed 5 Fast as routed through OpenRouter.

Revision ID: 0007
Revises: 0006
"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The model ID is stored as the LiteLLM proxy reports it, route prefix
    # included (design section 7.1a).
    op.create_index(
        "ix_embedding_hnsw_openrouter_cohere_5_fast",
        "embedding",
        ["embedding"],
        unique=False,
        postgresql_using="hnsw",
        postgresql_ops={"embedding": "vector_cosine_ops"},
        postgresql_where=sa.text("model_id = 'openrouter/cohere/embed-5-fast'"),
    )


def downgrade() -> None:
    op.drop_index(
        "ix_embedding_hnsw_openrouter_cohere_5_fast",
        table_name="embedding",
        postgresql_using="hnsw",
        postgresql_where=sa.text("model_id = 'openrouter/cohere/embed-5-fast'"),
    )
