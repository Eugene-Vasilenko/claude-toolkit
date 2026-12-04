#!/usr/bin/env bash
# Checks a finished worker unit. Usage: verify-commit.sh BRANCH BEFORE_SHA
# Exit: 0 ok | 1 branch guard failed (touch nothing) | 2 no new commit | 64 usage
#       3 .claude/deliver committed | 4 tree not clean
set -uo pipefail
[ $# -eq 2 ] || { echo "usage: verify-commit.sh BRANCH BEFORE_SHA" >&2; exit 64; }
dir="$(dirname "$0")"
"$dir/branch-guard.sh" "$1" "$2" || exit 1
if [ "$(git rev-parse HEAD)" = "$(git rev-parse "$2")" ]; then
  echo "verify-commit: no commit was created since $2" >&2; exit 2
fi
if git log --name-only --pretty=format: "$2..HEAD" | grep -q '^\.claude/deliver/'; then
  echo "verify-commit: .claude/deliver/ was committed; run park-changes.sh without a stash message, then retry" >&2; exit 3
fi
dirty="$(git status --short -- ':!.claude/deliver')"
if [ -n "$dirty" ]; then
  echo "verify-commit: tree is not clean after the commit:" >&2; echo "$dirty" >&2; exit 4
fi
