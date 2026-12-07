#!/usr/bin/env bash
# Dumps the database to a file and keeps the newest few.
#
#   deploy/backup.sh
#
# PostgreSQL holds everything the application stores, the original files
# and the figures included (design 4.4), so one dump is a whole backup. It
# is taken with the pg_dump of the Compose database's own container, while
# the application runs; it is one consistent snapshot.
#
# Settings, from the environment:
#   BACKUP_DIR       where the dumps go. Default: backups/ in the checkout,
#                    which git ignores.
#   BACKUP_KEEP      how many dumps are kept. Default: 7.
#   BACKUP_DATABASE  the database to dump. Default: llm_tradecraft.
#   BACKUP_MIN_FREE_MB  megabytes that must stay free in the folder's file
#                    system after the dump. Default: 1024. The dump is
#                    taken to be as large as the newest one there. With
#                    less room than both, nothing is dumped and nothing is
#                    removed (exit 3).
#
# A setting that is not in the environment is read from .env, where the
# backup service takes its own from, so that a dump made by hand goes to
# the same folder and keeps the same number as the service's.
#
# The `backup` service of compose.yaml runs this script on a schedule
# (deploy/backup-service.sh). BACKUP_IN_CONTAINER is set there: pg_dump is
# then that container's own and reaches the database over the network
# (PGHOST, PGPASSWORD).
#
# A dump holds the reports, which are copyrighted (design 10.2), and the
# hashes of the API keys. It is written for its owner alone to read. Keep
# the folder where the reports themselves may be kept.
set -euo pipefail

cd "$(dirname "$0")/.."

# The value of a setting: the environment's, or else the last line of .env
# that sets it, without quotes around it.
setting() {
    local name=$1 value=
    if [[ -n ${!name:-} ]]; then
        printf '%s' "${!name}"
        return
    fi
    local file=${BACKUP_ENV_FILE:-.env}
    if [[ -f $file ]]; then
        # As Compose reads it: `export` before the name and spaces around
        # the `=` are allowed.
        value=$(grep -E "^[[:space:]]*(export[[:space:]]+)?${name}[[:space:]]*=" "$file" |
            tail -n 1 | cut -d= -f2- | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//') || true
        if [[ $value =~ ^\"(.*)\"$ || $value =~ ^\'(.*)\'$ ]]; then
            value=${BASH_REMATCH[1]}
        fi
    fi
    printf '%s' "$value"
}

dir=$(setting BACKUP_DIR)
dir=${dir:-backups}
keep=$(setting BACKUP_KEEP)
keep=${keep:-7}
database=$(setting BACKUP_DATABASE)
database=${database:-llm_tradecraft}
min_free=$(setting BACKUP_MIN_FREE_MB)
min_free=${min_free:-1024}

if ! [[ $keep =~ ^[1-9][0-9]*$ ]]; then
    echo "BACKUP_KEEP must be a whole number of 1 or more." >&2
    exit 2
fi
if ! [[ $database =~ ^[a-z_][a-z0-9_]*$ ]]; then
    echo "BACKUP_DATABASE is not a database name." >&2
    exit 2
fi
if ! [[ $min_free =~ ^[0-9]{1,9}$ ]]; then
    echo "BACKUP_MIN_FREE_MB must be a whole number of megabytes." >&2
    exit 2
fi

# The PostgreSQL programs: those of the Compose database's container, or,
# in the backup service's container, its own.
if [[ -n ${BACKUP_IN_CONTAINER:-} ]]; then
    pg() { "$@"; }
else
    pg() { docker compose exec -T db "$@"; }
fi

# Newest first: the names sort by time.
dumps() {
    find "$dir" -maxdepth 1 -type f -name 'ltdb-*.dump' | sort -r
}

umask 077
mkdir -p "$dir"

# What a dump left behind when it was cut off, by a restart of the host for
# one. Not one of the last hour: that may be a dump being made now.
find "$dir" -maxdepth 1 -type f -name '.ltdb-*.dump.partial' -mmin +60 -delete

# Room for this dump and for what must stay free after it. The dump is
# taken to be as large as the newest one, or, with none to go by, as the
# database, which it does not exceed by much. The old dumps go only once
# the new one is kept, so for a moment the folder holds one more than
# BACKUP_KEEP.
# The whole list is read: `head` would close the pipe on a long one, and
# the script would end there.
newest=$(dumps | sed -n 1p)
if [[ -n $newest ]]; then
    expected=$(($(stat -c %s "$newest") / 1048576 + 1))
else
    expected=$(pg psql -U llm_tradecraft -d "$database" -X -At \
        -c 'SELECT pg_database_size(current_database()) / 1048576 + 1' </dev/null)
fi
free=$(df --output=avail -BM "$dir" | tail -n 1 | tr -dc '0-9')
if ((free < expected + min_free)); then
    echo "Not enough room in $dir: $free MB free, and the dump needs about" \
        "$expected MB with $min_free MB left free (BACKUP_MIN_FREE_MB)." \
        "Nothing was dumped." >&2
    exit 3
fi

name="ltdb-$(date -u +%Y%m%dT%H%M%SZ).dump"
partial="$dir/.$name.partial"
trap 'rm -f "$partial"' EXIT

pg pg_dump -U llm_tradecraft -d "$database" --format=custom --no-owner >"$partial"

# A dump that cannot be read back, or that has no reports in it, is not
# kept and does not push an older one out. The whole listing is read: a
# grep that stops at the first match closes the pipe, and the command
# that is still writing the listing then fails, now and then.
if ! pg pg_restore --list <"$partial" |
    grep -c 'TABLE DATA public report ' >/dev/null; then
    echo "The dump could not be read back; nothing was kept." >&2
    exit 1
fi

mv "$partial" "$dir/$name"
echo "$dir/$name ($(du -h "$dir/$name" | cut -f1))"

# Everything older than the newest $keep goes.
dumps | tail -n +"$((keep + 1))" |
    while IFS= read -r old; do
        rm -f -- "$old"
        echo "removed $old"
    done

# What the folder now takes, for whoever watches the disk.
free=$(df --output=avail -BM "$dir" | tail -n 1 | tr -dc '0-9')
echo "$(dumps | wc -l) dumps in $dir, $(dumps | xargs -r -d '\n' du -ch | tail -n 1 | cut -f1) in all; $free MB free"
