---
name: pr
description: >
  Creates or updates the GitHub pull request for the current branch: pick or verify the base branch, write or refresh the title and body following project conventions, link the issue, and open or edit the PR with gh. Never pushes.
argument-hint: '[base-branch] [--ready|--draft]'
disable-model-invocation: true
allowed-tools: Read Skill(brief:write) Bash(git status *) Bash(git branch --show-current) Bash(git log *) Bash(git diff *) Bash(git fetch *) Bash(git rev-parse *) Bash(git rev-list *) Bash(git merge-base *) Bash(gh pr view *) Bash(gh pr list *) Bash(gh issue view *) Bash(gh pr create *) Bash(gh pr edit *) Bash(gh pr ready *) Bash(gh repo view *)
---

# Create or update PR for the current branch

Project instructions override the rules below (except the stacked-PR base); write in English unless they say otherwise. Unclear on something that changes the result → ask.

Check for existing PRs on the current branch with `gh pr list --head "<branch>" --state all --json number,url,state,title,body,baseRefName,isDraft`:
- an `OPEN` PR exists → **update**;
- only `MERGED` or `CLOSED` PR(s) exist → report their URL and state and ask before creating a new PR;
- none → **create**.

## Shared rules

- **Preconditions.** Fetch first. Stop if the current branch is the default or a long-lived branch. Uncommitted changes → ask whether to go on without them. Never push:
  - branch not on origin → ask the user to run `! git push -u origin HEAD` and wait;
  - ahead of `origin/<branch>` → ask for `! git push` and wait;
  - diverged from `origin/<branch>` (e.g. after rebase or amend) → ask for `! git push --force-with-lease` and wait.
- **Base**: a branch given in the arguments; else, if the branch is stacked on another open PR (its head branch is an ancestor of `HEAD`; take the nearest), that PR's branch, even if project instructions prescribe another; else the base they prescribe, then the default branch. No commits ahead of `origin/<base>` → stop.
- **Issue.** Take the issue/task ID from the branch name (or commits/conversation if not in the branch). For a GitHub issue number, verify it with `gh issue view`; closed → warn.
- **Title** becomes the squash commit: Conventional Commits 1.0.0, imperative mood, at most 72 chars (including the task ID). Include the issue/task ID when one exists—follow the project's format if defined, otherwise put it after the colon as `[#<num>]` or `[<KEY-123>]` (e.g. `fix(auth): [#42] handle expired token`). Write it from the change, not by copying the issue title.
- **Unmergeable commits.** Warn if the branch contains commits the project forbids merging (e.g. WIP or temporary commits).
- **Body.** Assume an AI agent (as well as humans) will read this PR to review it. If the `brief:write` skill is available, invoke it first to guide the writing; otherwise keep it short, signal-dense, and focused on what changed and why. Fill the template below, keeping only sections with content:
  - Keep it easy to scan: plain language, short sentences, crisp bullets with the key point first, no walls of text.
  - Scale length to the change: a tiny fix needs only the issue line (or one sentence if there is no issue); most PRs fit in a few short bullets.
  - No diff walkthroughs, commit-by-commit recaps, file lists, test plans, or attribution. Never repeat the same point across sections.

  ```markdown
  ## Summary

  <!-- 2–5 short bullets (1–2 lines each): what changed and why. -->

  Closes #<issue>
  ```

  Optional—include between Summary and the issue line only when a reviewer would otherwise miss non-obvious context:
  - `## Decisions`: non-obvious trade-offs and design choices, each with the reason (and the rejected option if it matters).
  - `> [!IMPORTANT]` block: deploy/upgrade actions required (config, env vars, secrets, migrations, breaking API changes), one bullet each with the action.
  - `Stacked on #<pr>: the base moves to the target branch after it is merged.`
  - Other short sections (e.g. root cause, caveats, unrelated cleanups) only if a bullet in Summary isn't enough.

  The issue line (`Closes #<issue>`, or `Refs #<issue>` if partial) applies to GitHub issues; no GitHub issue → no line (unless project instructions define another format).

- **Verify, then report.** After `gh pr create` or `gh pr edit`, run `gh pr view --json url,baseRefName,isDraft,title` and check it matches the intent (fix and repeat if not). Then report URL, base, title, draft status, and issue.

## Mode: create

- Create without asking for approval, `--draft` unless the arguments include `--ready`, passing the body via `--body-file - <<'EOF'`.

## Mode: update

- Compare the existing PR (`title`, `body`, `baseRefName`, `isDraft`) against `origin/<base>..HEAD` and commits.
- **Preserve manual edits.** Keep user-added context, checked boxes, links, screenshots, and custom sections that are still accurate. Update only what became stale or missing; remove items only if the code they describe was reverted.
- **Title.** Keep the current title if it still accurately describes the whole PR and includes the issue/task ID (when one exists); do not churn it for cosmetic wording changes.
- **Base & stacked PR.** Change `--base` only if the arguments name a different branch or the stacked parent PR changed/merged (and update or remove the `Stacked on #<pr>` line accordingly).
- **Draft / Ready.** Never flip draft status automatically. Change it only when the arguments explicitly include `--ready` (`gh pr ready <number>`) or `--draft` (`gh pr ready --undo <number>`).
- **Approval.** If nothing changed, report that the PR is already up to date and stop. Otherwise, show a concise summary of the proposed changes and wait for approval before running `gh pr edit` if any of these hold:
  - the PR is not a draft;
  - `--title` changes;
  - `--base` changes;
  - existing body text is removed.
- Apply only what changed with `gh pr edit` (passing `--body-file - <<'EOF'` when the body changes).
