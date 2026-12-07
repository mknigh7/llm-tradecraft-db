# The API service, and the job worker with a different command (compose.yaml).
# Build context is the repository root.
FROM ghcr.io/astral-sh/uv:python3.14-bookworm-slim

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_DEV=1

# Dependencies first, so they are rebuilt only when the lock file changes.
COPY pyproject.toml uv.lock ./
# A workspace member: the lock file names it, though the image does not install it.
COPY cli ./cli
RUN uv sync --frozen --no-install-project

# The migrations are needed at run time: the API and the worker check the
# database against the newest one before they start.
COPY README.md LICENSE alembic.ini ./
COPY migrations ./migrations
COPY src ./src
RUN uv sync --frozen

RUN useradd --system --no-create-home api
USER api
EXPOSE 8000
# One process: rate limit counters are held in memory (design 10.1).
CMD ["/app/.venv/bin/uvicorn", "--factory", "llm_tradecraft_db.api.app:create_app", \
     "--host", "0.0.0.0", "--port", "8000"]
