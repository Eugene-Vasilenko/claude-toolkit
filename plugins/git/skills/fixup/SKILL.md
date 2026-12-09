---
name: fixup
description: Folds uncommitted changes (fixes, review feedback, CI fixes) into the existing branch commits they belong to instead of adding fix commits. Use when the user asks to put fixes into the right commits, fold changes into earlier commits, or fixup the branch. Never pushes. Do not use for creating new commits (use commit), rewriting the whole branch history (use reorganize), or rebasing onto an updated parent (use rebase-on-parent).
argument-hint: '[parent-branch]'
disable-model-invocation: true
---

# Fixup

Distribute uncommitted changes into the commits of the current branch that introduced what is being fixed, so the history reads as if it had been right the first time.

## Rules

- Only rewrite commits in `<base-sha>..HEAD`, where `<base-sha>` is `git merge-base <parent> HEAD`. Never rewrite commits already on the parent.
- Buildability wins over blame origin: if a fix changes an API, put it in the same commit as its callers' update even if the API was introduced earlier, so every commit stays buildable.
- Leftover hunks stay uncommitted: report any hunk that fits no commit in `<base-sha>..HEAD` instead of forcing it into an unrelated commit.
- Write reworded messages by Conventional Commits 1.0.0 unless project instructions say otherwise: imperative subject of at most 72 chars, a body only if needed to explain why, no AI attribution.
- Never push.

## Workflow

1. **Inspect state and record anchors.** Find `<parent>` from `$ARGUMENTS`, context, PR base, or reflog (ask if unclear). Print literal `<base-sha>` (`git merge-base <parent> HEAD`) and `<orig-head>` (`git rev-parse HEAD`), and inspect `git log --oneline <base-sha>..HEAD`, `git status --short`, and `git diff`. If there are no uncommitted changes or no commits in `<base-sha>..HEAD`, stop and tell the user.
2. **Assign hunks and create fixups.** Map each hunk to its target commit in `<base-sha>..HEAD` (applying the buildability rule when they conflict), leaving unrelated hunks unassigned. For each target commit, stage its hunks and run `git commit --fixup=<target-sha>`. When one file spans multiple commits (or both fixup and leftover hunks), write a patch to `/tmp` and stage with `git apply --cached /tmp/<patch>`.
3. **Fold fixups.** Run `GIT_SEQUENCE_EDITOR=true git rebase -i --autosquash --autostash <base-sha>` (substitute the literal SHA from step 1).
4. **Reword stale messages.** Check each touched commit; reword only those whose message became inaccurate or incomplete, leaving others alone.
   - Tip commit: `git commit --amend`
   - Earlier commit (one per run; write the new message to `/tmp/msg-<short-sha>.txt` first):
     `GIT_SEQUENCE_EDITOR="sed -i 's/^pick <short-sha>/reword <short-sha>/'" GIT_EDITOR="cp /tmp/msg-<short-sha>.txt" git rebase -i --autostash <base-sha>`
5. **Verify and report.** Check that:
   - `git diff <orig-head> HEAD` matches the folded changes (excluding leftover hunks),
   - `git status --short` shows only leftover hunks (or is clean),
   - `git log --oneline <base-sha>..HEAD` has every message on the right commit.
   If any check fails, fix and repeat (the original tip remains at `<orig-head>` in `git reflog`). Report updated commits, any leftover hunks, and—if the branch has a pushed upstream—remind the user it now needs `git push --force-with-lease`.

## Gotchas

- Interactive editors and `git add -p` hang in non-interactive shells; always use the non-interactive commands above (`GIT_SEQUENCE_EDITOR`, `GIT_EDITOR`, `/tmp` patches).
- `git rebase` refuses a dirty tree without `--autostash` when leftover hunks or untracked files exist.
- Passing `<parent>` instead of `<base-sha>` replays commits onto a moved parent; pass the literal `<base-sha>` printed in step 1 (each Bash call is a fresh shell).
