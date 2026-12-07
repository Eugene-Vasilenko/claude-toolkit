---
name: tidy-branch
description: Clean up the commits of the current git branch, in one of two modes. Fixup - distribute uncommitted changes (fixes, review feedback, CI failures) into the existing commits they belong to instead of adding "fix" commits. Reorganize - rewrite the whole branch into a clean, logical series that is easy to review (squash fixups, group changes by purpose). Use when the user asks to put fixes into the right commits, clean up, squash, reorganize or tidy the branch history, or prepare the branch for review. Never pushes.
argument-hint: '[fixup|reorganize] [parent-branch]'
disable-model-invocation: true
---

# Tidy branch

Two modes; the arguments may name one. Otherwise pick by the situation: uncommitted changes that fix existing commits → **fixup**; a messy committed history → **reorganize**. If unclear, ask.

## Shared rules

- Only the branch's own commits are candidates (`git log <parent>..HEAD`); never rewrite commits already on the parent. If the parent is unclear, find it as `${CLAUDE_SKILL_DIR}/../rebase-on-parent/SKILL.md` describes.
- Interactive editors do not work here: use `rebase -i` only with `GIT_SEQUENCE_EDITOR=true`. To split a file across commits use a patch (in `/tmp`) with `git apply --cached`.
- Make a backup branch first. Afterwards check that the tree is clean and `git diff <backup> HEAD` matches what was intended (empty for reorganize; equal to the original uncommitted changes for fixup).
- Delete the backup (`git branch -D <backup>`) once the checks pass, and tell the user (old commits stay reachable via `git reflog`). Keep it if a check failed or the user asks.
- Write new and reworded messages by Conventional Commits 1.0.0 unless project instructions say otherwise: imperative subject of at most 72 chars, a body only if needed and it says why, one commit one type. No AI attribution in rewritten messages.
- Never push.

## Mode: fixup

Put each uncommitted change into the commit of this branch that introduced the thing being fixed, so the history looks as if it had been right the first time.

- For each hunk, pick the commit it logically belongs to (`git blame` or the commit diffs). A hunk that fits no commit gets reported, not forced into one.
- Create `git commit --fixup=<sha>` commits, then fold them with `GIT_SEQUENCE_EDITOR=true git rebase -i --autosquash <parent>`. If the rebase conflicts, resolve it by understanding both sides.
- Keep every commit buildable: a fix that changes an API goes into the same commit as its callers' update, even if that is not where the API was introduced. Say so in the report.
- After folding, reword the messages of touched commits that became wrong or incomplete (subject describes old behavior, a signature change is missing). Leave other commits alone. Check that each message sits on the right commit.

## Mode: reorganize

Turn a messy history (a commit, then fixes, then more fixes) into a few commits where each one is a single understandable step, ordered like a story: preparation, main change, tests and docs. Fixes go into the commit they fix. The final code must stay identical; only the history changes.

- Look at the whole branch diff against its parent, then show the user the planned commits and wait for approval.
- Rebuild the history, e.g. `git reset --soft` to the base, then recommit in groups.
