#!/usr/bin/env bash
# The `backup` service of compose.yaml: runs deploy/backup.sh whenever the
# newest dump in the folder is older than the interval.
#
# Settings, from the environment (compose.yaml takes them from .env):
#   BACKUP_INTERVAL_HOURS  hours between dumps. Default: 24. With 0 the
#                          service makes none.
# and those of deploy/backup.sh: BACKUP_KEEP, BACKUP_MIN_FREE_MB,
# BACKUP_DATABASE, BACKUP_DIR.
#
# The age of the newest dump is what counts, not how long the service has
# run. So a container that is made again does not dump again, and a dump
# made by hand with deploy/backup.sh puts the next one off by an interval.
# A dump that fails is tried again after an hour (or after the interval,
# if that is shorter), and the dumps that exist stay.
set -uo pipefail

here=$(dirname "$0")
script=${BACKUP_SCRIPT:-$here/backup.sh}
dir=${BACKUP_DIR:-backups}
hours=${BACKUP_INTERVAL_HOURS:-24}
# How often the folder is looked at. A setting for the tests.
check=${BACKUP_CHECK_SECONDS:-60}

if ! [[ $hours =~ ^[0-9]{1,5}$ ]]; then
    echo "BACKUP_INTERVAL_HOURS must be a whole number of hours, or 0 for no dumps." >&2
    exit 2
fi
if ! [[ $check =~ ^[1-9][0-9]{0,4}$ ]]; then
    echo "BACKUP_CHECK_SECONDS must be a whole number of 1 or more." >&2
    exit 2
fi

hours=$((10#$hours))
if ((hours == 0)); then
    echo "BACKUP_INTERVAL_HOURS is 0: no dumps are made."
    # Not an exit: the service would be started again, over and over.
    exec sleep infinity
fi

interval=$((hours * 3600))
retry=$((interval < 3600 ? interval : 3600))
echo "A dump every $hours hours into $dir, the newest ${BACKUP_KEEP:-7} kept."

tried=0
while true; do
    now=$(date +%s)
    # When the newest dump was written, in seconds; nothing if there is none.
    newest=$(find "$dir" -maxdepth 1 -type f -name 'ltdb-*.dump' -printf '%T@\n' 2>/dev/null |
        sort -n | tail -n 1 | cut -d. -f1)
    if [[ -z $newest ]] || ((now - newest >= interval)); then
        if ((now - tried >= retry)); then
            tried=$now
            if ! "$script"; then
                echo "The dump failed. The next try is in $((retry / 60)) minutes." >&2
            fi
        fi
    fi
    sleep "$check"
done
