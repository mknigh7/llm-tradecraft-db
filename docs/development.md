# Development

How to run llm-tradecraft-db from the source tree and change it.
[operations.md](operations.md) covers running it from the images on a
host; [../frontend/README.md](../frontend/README.md) covers the web
frontend.

## Requirements

- [uv](https://docs.astral.sh/uv/), which installs Python 3.14 and the
  dependencies
- Docker with Compose 2.24 or newer, for PostgreSQL 17 with pgvector
- Node 22 or newer, to develop the frontend (the proxy's image builds it
  without)

## Setup

```bash
uv sync
docker compose up -d --wait db
uv run alembic upgrade head
```

The database listens on `127.0.0.1:5432`. Set `POSTGRES_PORT` to use another
port, and put a matching `DATABASE_URL` in `.env`:

```
DATABASE_URL=postgresql+psycopg://llm_tradecraft:llm_tradecraft@localhost:5433/llm_tradecraft
```

`.env.example` lists the settings a `.env` usually carries: the model proxy's
address and key, and the model aliases. Copy it to `.env` and fill it in.
The commands run from the source tree read it, and so do the services of
`compose.yaml`, which take it as their environment (all but
`DATABASE_URL`, which Compose sets).

## The administration command

`uv run llm-tradecraft-admin` is the command the `admin` service of
`compose.yaml` runs. Wherever [operations.md](operations.md) has
`docker compose run --rm admin …`, the same arguments work after
`uv run llm-tradecraft-admin`, and files are read from the host without
a mount:

```bash
uv run llm-tradecraft-admin key create --name "your name" --role operator
uv run llm-tradecraft-admin attack import --release 20.1
uv run llm-tradecraft-admin db app-role
```

## Running the API and a worker

Both refuse to start until the database is migrated. From the source
tree, restarting the API on changes:

```bash
uv run uvicorn --factory llm_tradecraft_db.api.app:create_app --reload
```

```bash
uv run llm-tradecraft-worker
```

The API listens on `127.0.0.1:8000` and lists its endpoints at `/docs`.
A worker runs one job at a time; start more for more throughput.

Started this way, both connect with `DATABASE_URL`, as the account that
owns the tables, and say so in a warning. That is for development. The
services of `compose.yaml` connect as a second role, `llm_tradecraft_app`,
which reads and writes rows and nothing else
([operations.md](operations.md#1-what-runs)). To run from the source tree
as that role, make it with `uv run llm-tradecraft-admin db app-role` and
start the process with the role's address in `DATABASE_URL`.

To run the API and worker of `compose.yaml` instead, built from the
working tree, make the role they connect as first (once, and again
after a change of `APP_DATABASE_PASSWORD`):

```bash
uv run llm-tradecraft-admin db app-role
```

```bash
docker compose up -d --build --wait api worker
```

`./rebuild.sh` builds and starts the whole Compose stack from the working
tree, and `./restart.sh` makes the containers again after a change to
`.env`.

Stop the API and every worker before running a migration.

## Tests and checks

```bash
uv run pytest
uv run ruff check .
uv run ruff format .
```

The tests need the Compose database running. Each run creates a scratch
database, migrates it, and drops it afterwards, so the development database
is not touched.

`uv run pytest -n 6 --dist loadfile` runs the same tests in six processes
(pytest-xdist), each with a scratch database of its own: about 75 seconds
where one process takes about four and a half minutes, on six cores.
`--dist loadfile` keeps a file's tests in one process, so a fixture a file
makes once is made once.

The frontend has its own checks and browser tests;
[../frontend/README.md](../frontend/README.md) has them.

On GitHub, `.github/workflows/ci.yml` runs `ruff`, `pytest` and the
frontend's `npm run check` on every pull request and every push to
`main`. It does not run the browser tests.

## Changing a model

After changing a SQLAlchemy model, create a migration and check that
models and migrations agree:

```bash
uv run alembic revision --autogenerate -m "describe the change"
uv run alembic check
```

## Changing the API

The `ltdb` client's list of operations and the Claude Code skill are made
from the API's OpenAPI document. After changing the API, write both
again; the tests fail until they match:

```bash
uv run python -m llm_tradecraft_db.api.client_spec > cli/src/llm_tradecraft_cli/operations.json
uv run ltdb skill > skills/llm-tradecraft/SKILL.md
```

The frontend's types are made from the same document
([../frontend/README.md](../frontend/README.md), "When the API changes").

## reportpdf

PDF conversion uses [`reportpdf`](https://github.com/mknigh7/reportpdf),
our own library, installed from PyPI at the version in the lock file. For
a new version run `uv lock --upgrade-package reportpdf`, then `uv sync`
and `uv run pytest`. To work on both projects at once, name a checkout as
its source for the time being, under `[tool.uv.sources]` in
`pyproject.toml` (`reportpdf = { path = "../reportpdf", editable = true }`),
and do not commit that.

## If the folder moves

If the repository folder is moved or renamed, recreate the virtual
environment with `rm -rf .venv && uv sync`.

## Layout

| Path | Contents |
|------|----------|
| `src/llm_tradecraft_db/db` | SQLAlchemy models, vocabularies, sessions, the application's role |
| `src/llm_tradecraft_db/storage` | Content-addressed blob storage |
| `src/llm_tradecraft_db/attack` | ATT&CK bundle parser and loader |
| `src/llm_tradecraft_db/api` | The HTTP API: app factory, authentication, rate limits, routes |
| `src/llm_tradecraft_db/ingest` | Report intake, the outbound fetch, conversion to Markdown, review, figure capture and selection |
| `src/llm_tradecraft_db/feeds` | Feed intake: the feed parser, the poll and triage jobs, the scheduler's tick, the decision |
| `src/llm_tradecraft_db/llm` | The client of the model proxy |
| `src/llm_tradecraft_db/enrich` | The model stages: extraction, technique mapping, figure description, entity resolution, indexing |
| `src/llm_tradecraft_db/names` | Names decided by a model |
| `src/llm_tradecraft_db/search` | Search by meaning and by words |
| `src/llm_tradecraft_db/briefs` | Emulation briefs |
| `src/llm_tradecraft_db/jobs` | The job queue, the worker, and the handler registry |
| `src/llm_tradecraft_db/keys.py`, `audit.py` | API keys and the audit trail, shared by the API and the admin command |
| `src/llm_tradecraft_db/cli.py` | The `llm-tradecraft-admin` command |
| `migrations` | Alembic migrations |
| `tests` | Tests, run against a real PostgreSQL |
| `Dockerfile`, `compose.yaml` | The image for the API, the worker, the scheduler and the admin command; the database, API, worker, scheduler, backup, admin and proxy services |
| `deploy` | The proxy's configuration and its image with the frontend (`proxy.Dockerfile`), the upgrade script, the backup and restore scripts, the browser tests' stack, the seed list of feeds (`feeds.toml`) |
| `cli`, `skills` | The `ltdb` client and the Claude Code skill made from it |
| `frontend` | The web frontend |
| `docs` | The design, operations, the user guide, the API tour and the known limitations |
