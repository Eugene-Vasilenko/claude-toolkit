---
name: reorganize
description: Rewrites the current git branch's commits into a clean, logical series easy to review (squashing fixups, grouping changes by purpose, ordered like a story) while keeping the final code identical. Use when the user asks to reorganize, squash, clean up, or tidy branch history or prepare a branch's commits for review. Never pushes. Do not use for folding uncommitted fixes into existing commits (use fixup), creating a new commit (use commit), or rebasing onto an updated parent (use rebase-on-parent).
argument-hint: '[parent-branch]'
disable-model-invocation: true
---

# Reorganize

Turn a messy committed history (a commit, then fixes, then more fixes) into a clean series of single-purpose commits ordered for review, with the final code unchanged.

## Rules

- Only rewrite commits in `<base-sha>..HEAD`, where `<base-sha>` is `git merge-base <parent> HEAD`. Never rewrite commits already on the parent.
- Code invariance: the final tree must be identical to the starting `HEAD`; only commit boundaries and messages change.
- Story order: group changes into understandable steps (preparation, main change, tests and docs), folding fixes into the commit they fix. Keep every commit buildable.
- Write commit messages by Conventional Commits 1.0.0 unless project instructions say otherwise: imperative subject of at most 72 chars, a body only if needed to explain why, one commit one type, no AI attribution.
- Never push.

## Workflow

1. **Check working tree and find base.** Run `git status --short`. If there are uncommitted or untracked changes, stop and ask the user whether to commit, stash, or run `fixup` first (mixing uncommitted work into a rewrite breaks the empty-diff check). Find `<parent>` from `$ARGUMENTS`, context, PR base, or reflog (ask if unclear). Print literal `<base-sha>` (`git merge-base <parent> HEAD`) and `<orig-head>` (`git rev-parse HEAD`). If `<base-sha>..HEAD` has fewer than 2 commits, tell the user there is nothing to reorganize and stop.
2. **Plan and get approval.** Inspect `git log --oneline <base-sha>..HEAD` and `git diff <base-sha>..HEAD`. Present the planned commits in order (proposed subject + files/changes in each) and wait for user approval before modifying history.
3. **Reset and recommit in groups.** Run `git reset <base-sha>` (substitute the literal SHA from step 1) to unstage everything while keeping all changes in the working tree. For each planned commit in order, stage its changes and commit with the planned message. When one file spans multiple commits, write a patch to `/tmp` and stage with `git apply --cached /tmp/<patch>`.
4. **Verify and report.** Check that:
   - `git status --short` is empty,
   - `git diff <orig-head> HEAD` is empty,
   - `git log --oneline <base-sha>..HEAD` matches the approved plan.
   If any check fails, fix and repeat (the original tip remains at `<orig-head>` in `git reflog`). Show `git log --oneline <base-sha>..HEAD`, confirm `git diff <orig-head> HEAD` is empty, and—if the branch has a pushed upstream—remind the user it now needs `git push --force-with-lease`.

## Gotchas

- `git reset <parent>` instead of `<base-sha>` pulls parent-only changes in reverse when `<parent>` has moved ahead; pass the literal `<base-sha>` printed in step 1 (each Bash call is a fresh shell).
- Interactive staging (`git add -p`) hangs in non-interactive shells; split a file across commits via a `/tmp` patch and `git apply --cached`.
