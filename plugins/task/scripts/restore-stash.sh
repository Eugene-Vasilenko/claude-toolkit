#!/usr/bin/env bash
# Restores work parked by park-changes.sh, looked up by its stash message (stash indexes shift).
# On conflict the stash is kept, so nothing is lost. Usage: restore-stash.sh STASH_MSG
# Exit: 0 restored, 1 no such stash, 2 pop failed (stash kept; tree may hold conflict markers), 64 usage.
set -euo pipefail
[ $# -eq 1 ] || { echo "usage: restore-stash.sh STASH_MSG" >&2; exit 64; }
ref="$(git stash list --format='%gd%x09%gs' | awk -F'\t' -v m="$1" '$2 ~ /^On [^:]*: / && substr($2, index($2, ": ") + 2) == m { print $1; exit }')"
[ -n "$ref" ] || { echo "restore-stash: no stash named '$1'" >&2; exit 1; }
if git stash pop "$ref"; then
  echo "restore-stash: restored '$1'"
else
  echo "restore-stash: pop of $ref failed; the stash is kept, resolve it by hand" >&2
  exit 2
fi
