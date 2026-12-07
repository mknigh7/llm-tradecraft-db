#!/usr/bin/env bash
# Brings a deployment to the code of this checkout, in one command. It is
# the first start too.
#
#   deploy/upgrade.sh
#   deploy/upgrade.sh --scale worker=3     what follows goes to the last
#                                          `docker compose up`
#
# The host needs Docker with Compose and nothing else: the frontend is
# built into the proxy's image, and the migrations run from the
# application's. In order:
#
#   1. the images are built: the application's and the proxy's;
#   2. the database is started, and the API, the workers and the scheduler
#      are stopped (the proxy answers 502 until step 6);
#   3. the database is dumped with deploy/backup.sh, if it has reports:
#      the way back from a migration is a restore (deploy/restore.sh).
#      UPGRADE_SKIP_BACKUP=1 leaves the dump out. The dump is written by
#      whoever runs this script, who must be able to write to the folder
#      of the dumps;
#   4. the migrations are run, as the account that owns the tables;
#   5. the application's role is made or put right
#      (APP_DATABASE_PASSWORD of .env);
#   6. every service is started: the database, the API, a worker, the
#      scheduler, the backup service and the proxy.
#
# A step before the last that fails ends the script there, with the
# application stopped and the database as that step left it. A migration that fails changes
# nothing: each runs in one transaction.
#
# Before the first start: .env (see .env.example), and the folder of the
# dumps, which must exist and belong to the backup service's user
# (BACKUP_DIR, ./backups; compose.yaml).
set -euo pipefail

cd "$(dirname "$0")/.."

compose() { docker compose --profile frontend "$@"; }
admin() { docker compose --profile admin run --rm -T admin "$@"; }

stopped=""
starting=""
trap 'if [[ $? -ne 0 ]]; then
    if [[ -n $starting ]]; then
        echo "The database is migrated, but not every service started: see" \
            "\`docker compose --profile frontend ps\`. Some of them may be running." >&2
    elif [[ -n $stopped ]]; then
        echo "The upgrade did not finish. The API, the workers and the scheduler are stopped." >&2
    fi
fi' EXIT

echo "== Building the images"
docker compose --profile frontend --profile admin build

echo "== Stopping the application"
docker compose up -d --wait db
docker compose stop api worker scheduler
stopped=1

if [[ ${UPGRADE_SKIP_BACKUP:-} == 1 ]]; then
    echo "== No dump (UPGRADE_SKIP_BACKUP=1)"
else
    has_reports=$(docker compose exec -T db psql -U llm_tradecraft -d llm_tradecraft -X -At \
        -c "SELECT to_regclass('public.report') IS NOT NULL" </dev/null)
    if [[ $has_reports == t ]]; then
        echo "== Dumping the database"
        # The database that is migrated, whatever the scheduled dumps are of.
        BACKUP_DATABASE=llm_tradecraft deploy/backup.sh
    fi
fi

echo "== Migrating the database"
admin db migrate
admin db app-role

echo "== Starting the services"
starting=1
compose up -d --wait "$@"
echo "The upgrade is done."
