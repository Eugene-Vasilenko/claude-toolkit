#!/usr/bin/env bash
# Prints the private per-worktree temp dir (created, mode 700). Usage: tmp-dir.sh
set -euo pipefail
top="$(git rev-parse --show-toplevel)" || { echo "tmp-dir: not inside a git repository" >&2; exit 1; }
branch="$(git branch --show-current)"
[ -n "$branch" ] || { echo "tmp-dir: detached HEAD, switch to a branch first" >&2; exit 1; }
hash="$(printf '%s\n' "$top" | cksum | awk '{print $1}')"
slug="$(printf '%s' "$branch" | tr '/ ' '--' | tr -cd '[:alnum:]._-')"
dir="/tmp/deliver-${hash}-${slug}"
mkdir -p -m 700 "$dir"
echo "$dir"
