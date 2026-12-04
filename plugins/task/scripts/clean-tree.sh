#!/usr/bin/env bash
# Exit 0 if .claude/deliver is gitignored and untracked and the tree is otherwise clean.
# Usage: clean-tree.sh
set -euo pipefail
dirty="$(git status --short -- ':!.claude/deliver')" || { echo "clean-tree: git status failed" >&2; exit 1; }
if [ -n "$dirty" ]; then
  echo "clean-tree: uncommitted changes, ask the user to commit or stash them first:" >&2
  echo "$dirty" >&2
  exit 1
fi
tracked="$(git ls-files .claude/deliver)"
if [ -n "$tracked" ]; then
  echo "clean-tree: tracked files under .claude/deliver, ask the user to untrack them and add it to .gitignore:" >&2
  echo "$tracked" >&2
  exit 1
fi
if ! git check-ignore -q .claude/deliver/; then
  echo "clean-tree: .claude/deliver/ is not gitignored, ask the user to add it to .gitignore (never edit it yourself)" >&2
  exit 1
fi
