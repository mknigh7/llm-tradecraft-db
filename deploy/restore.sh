#!/usr/bin/env bash
# Restores a dump made by deploy/backup.sh into a database of the Compose
# database service.
#
#   deploy/restore.sh backups/ltdb-20261115T101500Z.dump [database]
#
# The database is llm_tradecraft unless another is named. It is created if
# it does not exist. A database that already has tables is refused: nothing
# is ever written over. To put a dump back in place of the database in use,
# stop the API and every worker, drop or rename that database, and restore.
#
# What roles may do is not restored: a dump may name the application's
# role (llm_tradecraft_app), and a server that does not have it would
# refuse the whole dump. So after a restore the API and the workers cannot
# read the database until the role is given it again, as the last line
# printed says:
#
#   DATABASE_URL=... uv run llm-tradecraft-admin db app-role
#
# or, for the database the deployment uses, from the image:
#
#   docker compose run --rm admin db app-role
#
# The dump carries the schema and the migration it was at. The API and the
# workers start against the restored database only if that is the newest
# migration of the code they run; run `docker compose run --rm admin db
# migrate` if the dump is older.
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
    echo "usage: deploy/restore.sh DUMP [DATABASE]" >&2
    exit 2
fi

database=${2:-llm_tradecraft}

if [[ ! -f $1 ]]; then
    echo "No such file: $1" >&2
    exit 2
fi
# Before the directory changes: the path may be relative to the caller's.
dump=$(realpath -- "$1")
if ! [[ $database =~ ^[a-z_][a-z0-9_]*$ ]]; then
    echo "Not a database name: $database" >&2
    exit 2
fi

cd "$(dirname "$0")/.."

sql() {
    docker compose exec -T db psql -U llm_tradecraft -d "$1" -X -At -v ON_ERROR_STOP=1 -c "$2"
}

if [[ $(sql postgres "SELECT count(*) FROM pg_database WHERE datname = '$database'") == 0 ]]; then
    sql postgres "CREATE DATABASE $database" >/dev/null
    echo "created database $database"
elif [[ $(sql "$database" "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'") != 0 ]]; then
    echo "The database $database already has tables. Nothing was restored." >&2
    exit 1
fi

# All of it or none: a restore that fails leaves the database empty.
docker compose exec -T db \
    pg_restore -U llm_tradecraft -d "$database" --no-owner --no-privileges \
    --exit-on-error --single-transaction \
    <"$dump"

echo "restored into $database: migration $(sql "$database" 'SELECT version_num FROM alembic_version')," \
    "$(sql "$database" 'SELECT count(*) FROM report') reports," \
    "$(sql "$database" 'SELECT count(*) FROM blob') stored files"
echo "The application's role cannot read it yet. Give it the database, with" \
    "DATABASE_URL naming $database: uv run llm-tradecraft-admin db app-role"
