#!/usr/bin/env bash
# Exit 0 if still on BRANCH and BEFORE_SHA is an ancestor of HEAD (no branch switch, no history rewrite).
# On failure prints the state to report and exits 1: touch nothing. Usage: branch-guard.sh BRANCH BEFORE_SHA
set -uo pipefail
[ $# -eq 2 ] || { echo "usage: branch-guard.sh BRANCH BEFORE_SHA" >&2; exit 2; }
if [ "$(git branch --show-current)" = "$1" ] && git merge-base --is-ancestor "$2" HEAD 2>/dev/null; then
  exit 0
fi
{
  echo "branch-guard: the worker switched branches or rewrote history (expected branch '$1', base $2)"
  echo "--- git branch --show-current"; git branch --show-current
  echo "--- git log --oneline -5"; git log --oneline -5
  echo "--- git status --short"; git status --short
} >&2
exit 1
