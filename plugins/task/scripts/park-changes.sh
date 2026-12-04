#!/usr/bin/env bash
# Undoes a worker's commits without losing work: HEAD moves back to BEFORE_SHA, changes stay staged,
# .claude/deliver is unstaged. With STASH_MSG the changes are also stashed (clean tree for a resume).
# Never uses reset --hard or clean. Usage: park-changes.sh BRANCH BEFORE_SHA [STASH_MSG]
set -euo pipefail
[ $# -ge 2 ] || { echo "usage: park-changes.sh BRANCH BEFORE_SHA [STASH_MSG]" >&2; exit 2; }
"$(dirname "$0")/branch-guard.sh" "$1" "$2" || exit 1
git reset --soft "$2"
git restore --staged .claude/deliver 2>/dev/null || true
if [ -n "${3:-}" ]; then
  if [ -z "$(git status --short -- ':!.claude/deliver')" ]; then
    echo "park-changes: nothing to stash"
  else
    git stash push -u -m "$3"
    echo "park-changes: stashed as '$3'"
  fi
fi
