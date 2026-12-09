#!/usr/bin/env bash
# light-ripple-batches.sh — the ripple in batches: a batch of repositories, a wait for their CI, the CI check (a regression is reverted, never forced),
# and on to the next batch. It stops at the first unexplained failure (exit 3 from the walk) and at the first CI regression, and leaves the ledger as it
# was: running it again continues where it stopped.
#   scripts/light-ripple-batches.sh <state folder> <sididy-wisp folder> [batch size] [seconds to wait for CI]
set -u
STATE="$1"; WISP="$2"; SIZE="${3:-20}"; WAIT="${4:-240}"; LANE="${5:-}"; EXTRA="${6:-}"
LANEARG=(); [ -n "$LANE" ] && LANEARG=(--lane "$LANE")
HERE="$(cd "$(dirname "$0")" && pwd)"
n=0
while :; do
  n=$((n+1))
  echo "== batch $n ($SIZE repositories) $(date -u +%H:%M)"
  node "$HERE/light-ripple.mjs" --state "$STATE" --wisp "$WISP" --max "$SIZE" --stop-on-unexplained "${LANEARG[@]}" $EXTRA
  rc=$?
  if [ $rc -eq 3 ]; then echo "== stopped: an unexplained failure in batch $n"; exit 3; fi
  sleep "$WAIT"
  # one lane reads CI for all (the others would race it to revert the same commit)
  if [ -z "$LANE" ] || [ "${LANE%%/*}" = "0" ]; then
    out=$(node "$HERE/light-ripple.mjs" --state "$STATE" --wisp x --ci --revert 2>&1); echo "$out" | tail -12
    if echo "$out" | grep -q "CI REGRESSION"; then echo "== stopped: a CI regression after batch $n (reverted above)"; exit 4; fi
  fi
  left=$(node "$HERE/light-ripple.mjs" --state "$STATE" --wisp "$WISP" --count-left "${LANEARG[@]}" $EXTRA 2>/dev/null | tail -1)
  echo "== $left repositories left $(date -u +%H:%M)"
  [ "$left" -le 0 ] && break
done
echo "== all batches done"
