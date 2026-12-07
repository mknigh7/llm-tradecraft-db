#!/usr/bin/env bash
# The test stack of the frontend's browser tests (deploy/e2e/compose.yaml).
#
#   deploy/e2e/stack.sh up      create and migrate the test database, seed
#                               it, build and start the stack, and check
#                               that the API is on the test database
#   deploy/e2e/stack.sh seed    empty the test database and seed it again
#   deploy/e2e/stack.sh seeder  keep the seed ready: until it is stopped,
#                               seed the test database again on each
#                               POST to http://127.0.0.1:8083/seed
#   deploy/e2e/stack.sh down    stop and remove the containers; the
#                               database stays
#   deploy/e2e/stack.sh status  what is running, and on which database
#
# The database is llm_tradecraft_e2e, in the Postgres server of the
# development project (compose.yaml), which must be up. Its address is
# derived in one place, llm_tradecraft_db.testing.database, from the
# application's own settings, and handed to the migration, the seed and the
# API container by environment. It holds the password, so it is never
# written out, and this script never uses `set -x`.
#
# `seed` starts Python four times and asks the API container for its
# database: 8 to 9 seconds, of which the seeding itself is a little over
# one. A suite that seeds before each of its scenarios
# (frontend/scripts/e2e.sh real) starts `seeder` once instead. It makes the
# same checks when it starts, and before each seeding the one the seed
# makes itself: the address and the connection must both name a database
# that ends in `_e2e` (llm_tradecraft_db.testing.seeder). It listens on the
# loopback address only, and a request chooses neither the database nor
# where the files go. With E2E_SEEDER_OWNER=<pid> it stops when that
# process is gone.
#
# One user at a time. The stack is one Compose project, one port and one
# database, whichever checkout or session starts it, so `up`, `seed`,
# `seeder` and `down` hold a lock while they run (/tmp/ltdb-e2e.lock, or
# E2E_LOCK) and wait for whoever has it. A caller that holds it already
# is not made to wait for itself: frontend/scripts/e2e.sh takes it for the
# whole of its run, and `flock /tmp/ltdb-e2e.lock <command>` in front of
# either script does the same.
#
# The frontend is served from frontend/dist: build it first
# (`npm run build` in frontend/).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
here="$root/deploy/e2e"
out="$root/frontend/e2e/.stack"
proxy_port="${E2E_PROXY_PORT:-8081}"
standin_port="${E2E_STANDIN_PORT:-8082}"
seeder_port="${E2E_SEEDER_PORT:-8083}"
# As the system names it, to know it again among this process's open files.
lock="$(realpath -m "${E2E_LOCK:-/tmp/ltdb-e2e.lock}")"
cd "$root"

fail() {
    echo "stack.sh: $*" >&2
    exit 1
}

# Takes the stack for this process, waiting for another that has it. A
# process started by one that has the lock (e2e.sh, or `flock <file>
# <command>`) has the lock's file open already, and locking that
# descriptor is granted at once: it is the same lock. One that is open
# and not locked waits like any other.
take_lock() {
    local descriptor on=""
    for descriptor in /proc/$$/fd/*; do
        if [[ "$(readlink "$descriptor" 2>/dev/null)" == "$lock" ]]; then on="${descriptor##*/}"; fi
    done
    if [[ -z "$on" ]]; then
        exec 9>>"$lock"
        on=9
    fi
    if ! flock --nonblock "$on"; then
        echo "stack.sh: another run has the test stack ($lock); waiting for it" >&2
        flock "$on"
    fi
}

# Compose with its own .env loading off: nothing of the development
# configuration reaches this project except what is exported here.
compose() {
    docker compose --project-directory "$here" --file "$here/compose.yaml" \
        --env-file /dev/null "$@"
}

# The addresses of the test database, for this host and for the container.
addresses() {
    E2E_DATABASE_URL="$(uv run python -m llm_tradecraft_db.testing.database url)"
    E2E_API_DATABASE_URL="$(uv run python -m llm_tradecraft_db.testing.database url --container)"
    [[ -n "$E2E_DATABASE_URL" && -n "$E2E_API_DATABASE_URL" ]] ||
        fail "could not derive the test database's address"
    export E2E_API_DATABASE_URL
}

# What the database this host would write to calls itself.
host_database() {
    DATABASE_URL="$E2E_DATABASE_URL" uv run python -m llm_tradecraft_db.testing.database name
}

# What the running API container's own engine says its database is.
api_database() {
    compose exec -T testapi /app/.venv/bin/python -c '
from sqlalchemy import text
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.session import make_engine

with make_engine(get_settings().database_url).connect() as connection:
    print(connection.scalar(text("SELECT current_database()")))
'
}

api_running() {
    [[ -n "$(compose ps --quiet --status running testapi 2>/dev/null)" ]]
}

require_e2e() {
    local what="$1" name="$2"
    [[ "$name" == *_e2e ]] ||
        fail "$what is on the database '$name', which is not a test database. Nothing was written."
}

check_api() {
    local name
    name="$(api_database)" || fail "could not ask the API container for its database"
    if [[ "$name" != *_e2e ]]; then
        compose down --remove-orphans >/dev/null 2>&1 || true
        fail "the API container is on the database '$name', not a test database. The stack was stopped."
    fi
    echo "the API container is on the database: $name"
}

run_seed() {
    mkdir -p -m 700 "$out"
    chmod 700 "$out"
    require_e2e "this host" "$(host_database)"
    DATABASE_URL="$E2E_DATABASE_URL" uv run python -m llm_tradecraft_db.testing.seed --out "$out"
}

up() {
    [[ -f "$root/frontend/dist/index.html" ]] ||
        fail "frontend/dist is missing: run 'npm run build' in frontend/ first"
    addresses
    uv run python -m llm_tradecraft_db.testing.database create
    require_e2e "this host" "$(host_database)"
    DATABASE_URL="$E2E_DATABASE_URL" uv run alembic upgrade head
    # The API connects as a role of rows only, as a deployment's does: one
    # of the stack's own, not the development services'.
    uv run python -m llm_tradecraft_db.testing.database role
    run_seed
    compose build testapi
    compose up --detach --wait --remove-orphans
    check_api
    echo "the test stack is up: http://127.0.0.1:$proxy_port/app/ (stand-in control on port $standin_port)"
}

reseed() {
    addresses
    # A running API must be on the test database too, or the tests would
    # read one database while this writes another.
    if api_running; then
        check_api
    fi
    run_seed
}

# The seed, kept ready. In the foreground: whoever starts it stops it.
seeder() {
    addresses
    # As for `seed`: a running API must be on the test database too.
    if api_running; then
        check_api
    fi
    mkdir -p -m 700 "$out"
    chmod 700 "$out"
    require_e2e "this host" "$(host_database)"
    local owner=()
    [[ -n "${E2E_SEEDER_OWNER:-}" ]] && owner=(--owner "$E2E_SEEDER_OWNER")
    DATABASE_URL="$E2E_DATABASE_URL" exec uv run python -m llm_tradecraft_db.testing.seeder \
        --out "$out" --port "$seeder_port" "${owner[@]}"
}

status() {
    compose ps
    if api_running; then
        echo "the API container is on the database: $(api_database)"
        echo "stand-in: $(curl --silent --show-error --max-time 5 "http://127.0.0.1:$standin_port/_control" || true)"
    else
        echo "the API container is not running"
    fi
    echo "seeder: $(curl --silent --max-time 5 "http://127.0.0.1:$seeder_port/seed" || echo "not running")"
    if [[ -f "$out/manifest.json" ]]; then
        echo "seed output: $out"
    else
        echo "no seed output in $out"
    fi
}

case "${1:-}" in
up)
    take_lock
    up
    ;;
seed)
    take_lock
    reseed
    ;;
seeder)
    take_lock
    seeder
    ;;
down)
    take_lock
    # Compose reads the file even to stop; the address is not needed for it.
    export E2E_API_DATABASE_URL="unused"
    compose down --remove-orphans
    ;;
status)
    export E2E_API_DATABASE_URL="${E2E_API_DATABASE_URL:-unused}"
    status
    ;;
*)
    echo "usage: $0 up|seed|seeder|down|status" >&2
    exit 2
    ;;
esac
