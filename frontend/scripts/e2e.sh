#!/usr/bin/env bash
# The browser check, as one command (README.md, "The browser check"). It builds the
# application, starts the test stack (deploy/e2e/stack.sh: a seeded
# database of its own, the API with no worker and no model service, and
# the proxy on port 8081), and runs the Playwright suite in its container
# in Chromium, Firefox and Edge.
#
#   scripts/e2e.sh answered [playwright arguments]
#       The tests that answer the API's requests themselves, in parallel.
#       For one browser or one file: scripts/e2e.sh answered --project=chromium e2e/trial.spec.ts
#   scripts/e2e.sh real [browser ...]
#       The tests of e2e/real against the service itself, one at a time.
#       LTDB_REAL_ONLY=<text> runs only the files whose path has the text.
#   scripts/e2e.sh all
#       Both, in every browser. This is what is run before a merge.
#   scripts/e2e.sh baselines [playwright arguments]
#       Writes the baseline pictures again (Chromium). Only on purpose,
#       in the commit that changes the look, with the reason in its message.
#
# LTDB_E2E_NO_BUILD=1 skips the build.
#
# The real-API tests, for each browser: the database is seeded, and the
# reading tests (e2e/real/reads) run in one run of Playwright; then the
# write scenarios (e2e/real/writes) run in another, and the database is
# seeded again before each scenario, by the scenario itself
# (e2e/fixtures.ts, `fresh`). The seedings are asked of a seeder that this
# script starts and stops (deploy/e2e/stack.sh seeder): a seeding is then a
# little over a second. Before, each scenario had `stack.sh seed` (8 to 9
# seconds) and a container and a browser of its own (3 to 4 more).
#
# A real-API test that fails is tried once more (playwright.config.ts),
# and the run goes on to the end whatever fails. The summary at the end
# names every test that failed twice and every one that passed only when
# it was tried again (flaky), by browser; the script ends with 1 if any
# failed twice or a run broke off, and with 0 otherwise. A flaky test does
# not fail the run, and is always listed. `all` goes on to the real-API
# tests when an answered test failed, and ends with 1 then.
#
# One run at a time: the script holds the test stack's lock from before
# the build to its end, and waits for another run that has it
# (deploy/e2e/stack.sh).
set -euo pipefail

frontend="$(cd "$(dirname "$0")/.." && pwd)"
root="$(dirname "$frontend")"
stack="$root/deploy/e2e/stack.sh"
version="$(node -p "require('$frontend/package.json').devDependencies['@playwright/test']")"
image="ltdb-playwright:$version"
app="http://127.0.0.1:8081"

mode="${1:-all}"
[ "$#" -gt 0 ] && shift
case "$mode" in
  answered | real | all | baselines) ;;
  *)
    echo "usage: scripts/e2e.sh [answered|real|all|baselines] [arguments]" >&2
    exit 2
    ;;
esac

# The stack has one user at a time (deploy/e2e/stack.sh, which names the
# lock's file). Held on descriptor 9 until this script ends; the stack's
# own commands, started from here, find it held.
lock="$(realpath -m "${E2E_LOCK:-/tmp/ltdb-e2e.lock}")"
# Whoever started this script may have the lock already
# (`flock <file> scripts/e2e.sh ...`): then the file is open here, and
# locking that descriptor is granted at once. One that is open and not
# locked waits like any other.
lock_on=""
for descriptor in /proc/$$/fd/*; do
  if [ "$(readlink "$descriptor" 2>/dev/null)" = "$lock" ]; then lock_on="${descriptor##*/}"; fi
done
if [ -z "$lock_on" ]; then
  exec 9>>"$lock"
  lock_on=9
fi
if ! flock --nonblock "$lock_on"; then
  echo "e2e.sh: another run has the test stack ($lock); waiting for it" >&2
  flock "$lock_on"
fi

if ! docker image inspect "$image" >/dev/null 2>&1; then
  docker build --build-arg "PLAYWRIGHT_VERSION=$version" -t "$image" - < "$frontend/e2e/Dockerfile"
fi
if [ "${LTDB_E2E_NO_BUILD:-}" != "1" ]; then
  (cd "$frontend" && npm run build)
fi
"$stack" up

mkdir -p "$frontend/test-results" "$frontend/e2e/baselines"

# The suite, in the container. The source is read-only there; the baselines
# and what a failed test leaves (the pictures of a failed comparison, the
# page as it stood) are the two places it writes. Playwright empties the
# directory it writes to when it starts, so each run of it has its own
# under test-results: `out` for the answered tests, and one for each run
# of the real-API tests (below).
kept=out
playwright() {
  docker run --rm --network host --ipc host \
    --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -e LTDB_APP="$app" -e LTDB_E2E_OUT="/work/test-results/$kept" \
    -e LTDB_REAL="${LTDB_REAL:-}" \
    -e LTDB_SEEDER="${LTDB_SEEDER:-}" -e LTDB_E2E_RESULTS="${LTDB_E2E_RESULTS:-}" \
    -v "$frontend":/work:ro \
    -v "$frontend/test-results":/work/test-results \
    -v "$frontend/e2e/baselines":/work/e2e/baselines \
    -w /work "$image" npx playwright test "$@"
}

answered() {
  LTDB_REAL="" playwright "$@"
}

# The seeder of a real-API run (deploy/e2e/stack.sh seeder), and the file
# the runs of Playwright list their tests in (e2e/support/results.ts). It
# is in test-results/real, with a directory for what each run left:
# real/chromium-reads, real/chromium-writes, and so on.
seeder="http://127.0.0.1:${E2E_SEEDER_PORT:-8083}"
seeder_pid=""
results="$frontend/test-results/real/results.tsv"

stop_seeder() {
  [ -n "$seeder_pid" ] || return 0
  kill "$seeder_pid" 2>/dev/null || true
  wait "$seeder_pid" 2>/dev/null || true
  seeder_pid=""
}

start_seeder() {
  # One left by a run that was killed, or another checkout's, would write
  # its keys elsewhere than these tests read them.
  if curl --silent --max-time 2 "$seeder/seed" >/dev/null 2>&1; then
    echo "e2e.sh: something answers at $seeder already; stop it first (deploy/e2e/stack.sh status)" >&2
    exit 1
  fi
  trap stop_seeder EXIT
  E2E_SEEDER_OWNER=$$ "$stack" seeder &
  seeder_pid=$!
  local tries=0
  until curl --silent --fail --max-time 2 "$seeder/seed" >/dev/null 2>&1; do
    tries=$((tries + 1))
    if ! kill -0 "$seeder_pid" 2>/dev/null || [ "$tries" -gt 300 ]; then
      echo "e2e.sh: the seeder did not start" >&2
      exit 1
    fi
    sleep 0.2
  done
}

seed_again() {
  curl --silent --show-error --fail --max-time 120 --request POST "$seeder/seed" >/dev/null
}

minutes() {
  printf '%dm%02ds' $(($1 / 60)) $(($1 % 60))
}

# One run of Playwright in a real-API run: the tests of one part (reads or
# writes) in one browser. A failed test does not end the script: what the
# run came to is in the results file. A run that did not write its last
# line there broke off (the container was killed, the configuration did
# not load), and so did one that failed and named no test; either is
# written down, with whatever the run had found before.
real_run() {
  local browser="$1" part="$2" status=0 before started=$SECONDS
  shift 2
  before="$(wc -l < "$results")"
  kept="real/$browser-$part"
  LTDB_REAL=1 LTDB_SEEDER="$seeder" LTDB_E2E_RESULTS=/work/test-results/real/results.tsv \
    playwright "--project=$browser" "$@" || status=$?
  kept=out
  if ! awk -F '\t' -v after="$before" 'NR > after && $1 == "done" { ended = 1 } END { exit !ended }' "$results"; then
    broke_off "$browser" "$part" "Playwright ended with $status before the end of its tests"
  elif [ "$status" -ne 0 ] && ! awk -F '\t' -v after="$before" '
      NR > after && ($1 == "unexpected" || $1 == "interrupted" || $1 == "not run") { named = 1 }
      END { exit !named }' "$results"; then
    broke_off "$browser" "$part" "Playwright ended with $status and named no failed test"
  fi
  times+=("$browser $part $(minutes $((SECONDS - started)))")
}

# The summary is made of the results file alone: a line that cannot be
# written there ends the script, whoever called.
broke_off() {
  if ! printf 'broken off\t%s\t%s\t%s\n' "$1" "e2e/real/$2" "$3" >> "$results"; then
    echo "e2e.sh: $results cannot be written to" >&2
    exit 1
  fi
}

# The lines of the results file with an outcome, as "[browser] file › title".
listed() {
  awk -F '\t' -v outcome="$1" '$1 == outcome { printf "    [%s] %s › %s\n", $2, $3, $4 }' "$results"
}

count() {
  awk -F '\t' -v outcome="$1" '$1 == outcome { n++ } END { print n + 0 }' "$results"
}

# What the whole real-API run came to. Returns 1 if a test failed twice or
# a run broke off.
real_summary() {
  local passed flaky failed skipped cut broken line
  passed="$(count expected)"
  flaky="$(count flaky)"
  failed="$(count unexpected)"
  skipped="$(count skipped)"
  cut=$(($(count interrupted) + $(count "not run")))
  broken="$(count "broken off")"
  echo
  echo "The real-API tests, in ${browsers[*]}:"
  for line in "${times[@]}"; do echo "  $line"; done
  if [ "$failed" -gt 0 ]; then
    echo "  FAILED twice, the first time and when tried again ($failed):"
    listed unexpected
  fi
  if [ "$cut" -gt 0 ]; then
    echo "  NOT FINISHED, the run was cut short ($cut):"
    listed interrupted
    listed "not run"
  fi
  if [ "$broken" -gt 0 ]; then
    echo "  BROKEN OFF, a run of Playwright that did not come to its end, or failed and named no test ($broken):"
    listed "broken off"
  fi
  if [ "$flaky" -gt 0 ]; then
    echo "  FLAKY, failed and then passed when tried again ($flaky):"
    listed flaky
  fi
  echo "  $passed passed, $flaky flaky, $failed failed, $skipped skipped, $cut not finished, $broken broken off"
  if [ "$((failed + flaky + cut + broken))" -gt 0 ]; then
    echo "  What each run left of a failed test is in $frontend/test-results/real/<browser>-<reads|writes>."
  fi
  [ "$failed" -eq 0 ] && [ "$cut" -eq 0 ] && [ "$broken" -eq 0 ]
}

real() {
  browsers=("$@")
  local browser file
  [ "${#browsers[@]}" -eq 0 ] && browsers=(chromium firefox edge)
  local only="${LTDB_REAL_ONLY:-}"
  # The files asked for, as paths under e2e/real: all of them, or those
  # whose path has the text of LTDB_REAL_ONLY.
  local reads=() writes=()
  for file in "$frontend"/e2e/real/reads/*.spec.ts "$frontend"/e2e/real/writes/*.spec.ts; do
    [ -e "$file" ] || continue
    file="${file#"$frontend"/e2e/real/}"
    if [ -n "$only" ] && [[ "$file" != *"$only"* ]]; then continue; fi
    case "$file" in
      reads/*) reads+=("$file") ;;
      writes/*) writes+=("$file") ;;
    esac
  done
  if [ "${#reads[@]}" -eq 0 ] && [ "${#writes[@]}" -eq 0 ]; then
    echo "e2e.sh: no test file of e2e/real has '$only' in its path; nothing was run" >&2
    exit 1
  fi
  times=()
  # What an earlier run left is not this run's. Checked, not left to
  # `set -e`: `all` calls this where that does not end the script.
  if ! { rm -rf "$frontend/test-results/real" && mkdir -p "$frontend/test-results/real" && : > "$results"; }; then
    echo "e2e.sh: $frontend/test-results/real cannot be written to" >&2
    exit 1
  fi
  start_seeder
  for browser in "${browsers[@]}"; do
    if [ "${#reads[@]}" -gt 0 ]; then
      # The reading tests change nothing: one seeding for all of them.
      if seed_again; then
        real_run "$browser" reads "${reads[@]}"
      else
        broke_off "$browser" reads "the database was not seeded, and the reading tests were not run"
      fi
    fi
    if [ "${#writes[@]}" -gt 0 ]; then
      # Each scenario asks for its own seeding before it starts.
      real_run "$browser" writes "${writes[@]}"
    fi
  done
  stop_seeder
  real_summary
}

case "$mode" in
  answered) answered "$@" ;;
  real) real "$@" ;;
  all)
    status=0
    answered || status=1
    real || status=1
    [ "$status" -eq 0 ] || echo "e2e.sh: tests failed; see above" >&2
    exit "$status"
    ;;
  baselines) LTDB_REAL="" playwright --project=chromium --update-snapshots=changed "$@" ;;
esac
