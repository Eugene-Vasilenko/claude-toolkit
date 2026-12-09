---
name: commit
description: Creates a git commit for the current changes. Use whenever the user asks to commit, make a commit, or save changes to git. Never pushes. Do not use for pushing, amending, squashing or rewriting history (use fixup or reorganize for history) or for opening a PR.
allowed-tools: Bash(git status *) Bash(git diff *) Bash(git log *) Bash(git add *) Bash(git commit *) Bash(git restore --staged *)
---

# Commit

Commit the current changes. Stage only the relevant files. Do not push.

Unless you have instructions that say otherwise, follow Conventional Commits 1.0.0 and these rules:

- Subject in imperative mood, at most 72 chars.
- Body only if needed, and it says why.
- One commit, one type. Changes of different types go into separate commits.

Finish with `git log -1 --stat` and `git status --short` and show the result; if files that belong in the commit were left out, say so instead of committing again.
