---
name: rebase-on-parent
description: Rebases the current git branch onto the latest tip of its parent branch (the branch it was created from). Use when the user says the parent branch got new commits or was rebased, or asks to "rebase on parent". Never pushes.
argument-hint: '[parent-branch]'
disable-model-invocation: true
---

# Rebase on parent

Rebase the current branch onto the latest tip of its parent branch.

- Find the parent from the arguments, context, the PR base or the reflog; ask if unclear. Fetch first (`git fetch origin`).
- Rebase onto `origin/<parent>` when it exists, since fetch does not update the local `<parent>`; use the local branch only if the parent has no remote.
- Move only the branch's own commits: if the parent was itself rebased, a plain `git rebase <parent-ref>` drags its old commits along. Use `git rebase --onto <parent-ref> $(git merge-base --fork-point <parent-ref> HEAD)` (`<parent-ref>` is `origin/<parent>` or the local parent), or ask the user for the old base if there is no fork point.
- Stash local changes (including untracked) before the rebase and pop them after it finishes.
- Resolve conflicts by understanding both sides, not by picking one. Read what the branch is meant to achieve (its commits, PR, issue) and what the parent changed (`git log <old-base>..<parent-ref>`), then merge the intent so neither side's logic breaks. If the parent changed an API, structure or behavior the branch relies on, rework the branch's code to fit it, even beyond the conflicting lines. Ask the user only when the two intents truly contradict each other.
- After every rebase, conflicts or not, check that the project builds and the relevant tests pass; if not, fix and repeat.
- If it goes wrong, `git rebase --abort`; the old branch tip stays in `git reflog`.
- If the branch was already pushed, tell the user it now needs `git push --force-with-lease`. Do not run it.
