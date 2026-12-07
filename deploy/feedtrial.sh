#!/usr/bin/env bash
# A trial of feed intake with real feeds and real model calls, in a
# database of its own (design 6.12).
#
#   deploy/feedtrial.sh up            create and migrate the trial database,
#                                     build the scheduler image, and start a
#                                     worker, an API and a scheduler on it
#   deploy/feedtrial.sh admin ARGS    llm-tradecraft-admin on the trial database
#   deploy/feedtrial.sh key           make an operator key for the trial API
#   deploy/feedtrial.sh status        the containers, and what the database holds
#   deploy/feedtrial.sh down          remove the three containers; the
#                                     database stays
#   deploy/feedtrial.sh down --drop   remove them and drop the database
#
# The database is llm_tradecraft_feedtrial, in the Postgres server of the
# development project (compose.yaml), which must be up. The development
# database and the development containers are not touched: the three
# containers here are started with `docker compose run` from the scheduler
# image, under names of their own.
#
# The database's address is derived in Python from the application's own
# settings, with the database name replaced, and handed on by environment.
# It holds the password, so it is never written out, and this script never
# uses `set -x`. Whatever is about to use the database first asks it for
# its name and refuses any other.
#
# One `up` hands out at most ten triage jobs, less those the trial database
# already holds, and its scheduler stops by itself after 90 minutes. A
# tick run by hand (`admin feeds tick`) is given the same allowance, worked
# out again from what the database holds then.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

TRIAL_DATABASE="llm_tradecraft_feedtrial"
TICK_LIMIT=10
SCHEDULER_MINUTES=90
API_PORT=8001
WORKER="ltdb-feedtrial-worker"
API="ltdb-feedtrial-api"
SCHEDULER="ltdb-feedtrial-scheduler"
private="$root/.feedtrial"
admin_bin="/app/.venv/bin/llm-tradecraft-admin"

fail() {
    echo "feedtrial.sh: $*" >&2
    exit 1
}

# The trial database's address, for this host or for a container.
address() {
    uv run python - "$TRIAL_DATABASE" "${1:-host}" <<'PY'
import sys

from sqlalchemy import make_url

from llm_tradecraft_db.config import get_settings

try:
    url = make_url(get_settings().database_url).set(database=sys.argv[1])
except Exception:
    # The error would quote the address, and a password with it.
    sys.exit("feedtrial.sh: the database address (DATABASE_URL) cannot be read")
if sys.argv[2] == "container":
    url = url.set(host="db", port=5432)
print(url.render_as_string(hide_password=False))
PY
}

addresses() {
    TRIAL_URL="$(address host)"
    TRIAL_CONTAINER_URL="$(address container)"
    [[ -n "$TRIAL_URL" && -n "$TRIAL_CONTAINER_URL" ]] ||
        fail "could not derive the trial database's address"
}

# One statement on the server's maintenance database.
maintenance() {
    uv run python - "$1" <<'PY'
import sys

from sqlalchemy import create_engine, make_url, text

from llm_tradecraft_db.config import get_settings

url = make_url(get_settings().database_url).set(database="postgres")
engine = create_engine(url, isolation_level="AUTOCOMMIT")
with engine.connect() as connection:
    connection.execute(text(sys.argv[1]))
engine.dispose()
PY
}

# Whether the server has the trial database. A server that cannot be
# reached is an error, not "no".
exists() {
    local found
    found="$(uv run python - "$TRIAL_DATABASE" <<'PY'
import sys

from sqlalchemy import create_engine, make_url, text

from llm_tradecraft_db.config import get_settings

url = make_url(get_settings().database_url).set(database="postgres")
engine = create_engine(url)
try:
    with engine.connect() as connection:
        found = connection.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": sys.argv[1]}
        )
except Exception as error:
    sys.exit(f"feedtrial.sh: the database server cannot be reached ({type(error).__name__})")
print("yes" if found else "no")
PY
    )" || exit 1
    [[ "$found" == "yes" ]]
}

# One value read from the database this host is about to use.
ask() {
    DATABASE_URL="$TRIAL_URL" uv run python - "$1" <<'PY'
import sys

from sqlalchemy import create_engine, text

from llm_tradecraft_db.config import get_settings

engine = create_engine(get_settings().database_url)
with engine.connect() as connection:
    for row in connection.execute(text(sys.argv[1])):
        print(*row)
engine.dispose()
PY
}

# Migrate the trial database, and only it: the address is given to
# Alembic itself, so no ALEMBIC_CONFIG and no `sqlalchemy.url` of a
# configuration file decides where the migrations run, and the connection
# is asked for its database's name once more before anything is changed.
migrate() {
    DATABASE_URL="$TRIAL_URL" uv run python - "$TRIAL_DATABASE" "$root" <<'PY'
import sys

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text

from llm_tradecraft_db.config import get_settings

url = get_settings().database_url
engine = create_engine(url)
with engine.connect() as connection:
    name = connection.scalar(text("SELECT current_database()"))
engine.dispose()
if name != sys.argv[1]:
    sys.exit(f"feedtrial.sh: refused to migrate the database {name!r}")
config = Config(f"{sys.argv[2]}/alembic.ini")
config.set_main_option("script_location", f"{sys.argv[2]}/migrations")
config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
command.upgrade(config, "head")
PY
}

# Refuse unless the database this host is about to use is the trial one.
require_trial() {
    local name
    name="$(ask "SELECT current_database()")" || fail "the trial database cannot be reached"
    [[ "$name" == "$TRIAL_DATABASE" ]] ||
        fail "this host would use the database '$name', not $TRIAL_DATABASE. Nothing was written."
}

# The same question, asked from inside a container of the image.
require_trial_in_container() {
    local name
    name="$(DATABASE_URL="$TRIAL_CONTAINER_URL" docker compose run --rm --no-deps --no-TTY \
        -e DATABASE_URL scheduler /app/.venv/bin/python -c '
from sqlalchemy import text
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.session import make_engine

with make_engine(get_settings().database_url).connect() as connection:
    print(connection.scalar(text("SELECT current_database()")))
' 2>/dev/null | tail -n 1 | tr -d '\r')" || fail "a container could not reach the trial database"
    [[ "$name" == "$TRIAL_DATABASE" ]] ||
        fail "a container would use the database '$name', not $TRIAL_DATABASE. Nothing was started."
}

# The trial's containers that exist, running or not, in $containers.
# Docker that cannot be asked is an error, not "none".
find_containers() {
    containers="$(docker ps --all --filter "name=^ltdb-feedtrial-" --format '{{.Names}}')" ||
        fail "Docker cannot be asked which containers exist"
}

# Start one container of the scheduler image on the trial database.
start() {
    local name="$1"
    shift
    DATABASE_URL="$TRIAL_CONTAINER_URL" FEEDS_ENABLED=true \
        FEED_TRIAGE_DAILY_LIMIT="$daily_limit" \
        docker compose run --detach --no-deps --name "$name" \
        -e DATABASE_URL -e FEEDS_ENABLED -e FEED_TRIAGE_DAILY_LIMIT "$@" >/dev/null
    # A container made by `run` must not come back by itself: the
    # scheduler's own end after its time is meant to be the end.
    docker update --restart=no "$name" >/dev/null
}

# What the ticks may still queue: ten triage jobs for the whole trial,
# however often it is started. The tick itself holds back the jobs of the
# last 24 hours, so the limit it is given is ten less the older ones.
# "Older" starts at 22 hours: a job that would pass the 24 hours while a
# scheduler runs (90 minutes) is then counted twice, never not at all.
allowance() {
    local older
    made="$(ask "SELECT count(*) FROM job WHERE kind = 'feed_triage'")"
    older="$(ask "SELECT count(*) FROM job WHERE kind = 'feed_triage' AND created_at < now() - interval '22 hours'")"
    [[ "$made" =~ ^[0-9]+$ && "$older" =~ ^[0-9]+$ ]] || fail "could not count the trial's triage jobs"
    daily_limit=$((TICK_LIMIT - older))
    ((daily_limit >= 0)) || daily_limit=0
}

up() {
    find_containers
    [[ -z "$containers" ]] || fail "trial containers exist already; run 'deploy/feedtrial.sh down' first"
    addresses
    if ! exists; then
        maintenance "CREATE DATABASE llm_tradecraft_feedtrial"
        echo "created the database $TRIAL_DATABASE"
    fi
    require_trial
    migrate
    docker compose build scheduler
    require_trial_in_container
    allowance
    local left=$((TICK_LIMIT - made))
    ((left >= 0)) || left=0
    echo "$made triage jobs exist; this run's ticks may queue $left more"
    start "$WORKER" scheduler /app/.venv/bin/llm-tradecraft-worker
    start "$API" --publish "127.0.0.1:$API_PORT:8000" scheduler \
        /app/.venv/bin/uvicorn --factory llm_tradecraft_db.api.app:create_app \
        --host 0.0.0.0 --port 8000
    start "$SCHEDULER" scheduler timeout "${SCHEDULER_MINUTES}m" sh -c \
        "while true; do $admin_bin feeds tick; sleep 300; done"
    echo "the trial is up: API on http://127.0.0.1:$API_PORT, scheduler for $SCHEDULER_MINUTES minutes"
}

# A tick run by hand keeps to the same allowance as the scheduler's.
admin() {
    addresses
    require_trial
    allowance
    DATABASE_URL="$TRIAL_URL" FEEDS_ENABLED=true FEED_TRIAGE_DAILY_LIMIT="$daily_limit" \
        uv run llm-tradecraft-admin "$@"
}

key() {
    local made_key
    addresses
    require_trial
    made_key="$(DATABASE_URL="$TRIAL_URL" uv run llm-tradecraft-admin key create \
        --name feedtrial --role operator 2>/dev/null)" || fail "no key could be made"
    [[ "$made_key" == ltdb_* ]] || fail "no key could be made"
    umask 077
    mkdir -p "$private"
    # Written as a header for `curl --header @FILE`, and used only from there.
    printf 'Authorization: Bearer %s\n' "$made_key" >"$private/operator.header"
    chmod 600 "$private/operator.header"
    echo "an operator key for the trial API is in .feedtrial/operator.header"
}

status() {
    docker ps --all --filter "name=^ltdb-feedtrial-" \
        --format '{{.Names}}  {{.Status}}' || fail "Docker cannot be asked which containers exist"
    addresses
    if exists; then
        require_trial
        echo "jobs by kind and state:"
        ask "SELECT kind, state, count(*) FROM job GROUP BY kind, state ORDER BY kind, state"
        echo "feed items by state and decision:"
        ask "SELECT state, coalesce(decision, '-'), count(*) FROM feed_item GROUP BY 1, 2 ORDER BY 1, 2"
    else
        echo "the database $TRIAL_DATABASE does not exist"
    fi
}

down() {
    # The containers first, and by name: this needs no database.
    docker rm --force "$SCHEDULER" "$WORKER" "$API" >/dev/null 2>&1 || true
    find_containers
    [[ -z "$containers" ]] || fail "these trial containers could not be removed: $containers"
    echo "the trial containers are removed"
    if [[ "${1:-}" == "--drop" ]]; then
        maintenance "DROP DATABASE IF EXISTS llm_tradecraft_feedtrial WITH (FORCE)"
        rm -rf "$private"
        echo "dropped the database $TRIAL_DATABASE"
    else
        echo "the database $TRIAL_DATABASE stays; 'down --drop' removes it"
    fi
}

case "${1:-}" in
up) up ;;
admin)
    shift
    admin "$@"
    ;;
key) key ;;
status) status ;;
down) down "${2:-}" ;;
*)
    echo "usage: $0 up | admin ARGS... | key | status | down [--drop]" >&2
    exit 2
    ;;
esac
