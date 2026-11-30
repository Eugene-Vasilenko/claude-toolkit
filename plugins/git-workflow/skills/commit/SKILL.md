---
name: commit
description: Create a git commit for the current changes. Use whenever the user asks to commit, make a commit, or save changes to git. Never pushes.
allowed-tools: Bash(git add *) Bash(git commit *) Bash(git restore --staged *)
---

# Commit

Commit the current changes. Stage only the relevant files. Do not push.

Unless you have instructions that say otherwise, follow Conventional Commits 1.0.0 and these rules:

- Subject in imperative mood, at most 72 chars.
- Body only if needed, and it says why.
- One commit, one type. Changes of different types go into separate commits.
