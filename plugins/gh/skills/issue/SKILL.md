---
name: issue
description: >
  Creates or updates a GitHub issue with gh: checks for duplicates, writes an outcome-first title and body following project conventions, applies existing labels, and opens or edits the issue. Do not use for pull requests (use pr) or for implementing the issue.
argument-hint: '[#<number>|<url>] [description]'
disable-model-invocation: true
allowed-tools: Read Skill(brief:write) Bash(gh issue list *) Bash(gh issue view *) Bash(gh issue create *) Bash(gh issue edit *) Bash(gh label list *) Bash(gh repo view *)
---

# Create or update a GitHub issue

Project instructions override the rules below; write in English unless they say otherwise. If the goal or expected outcome is too vague to write a checkable issue, ask before drafting.

Mode selection:
- arguments name an issue number (`#123`, `123`) or URL (or the user asks to update a specific issue from context) → **update**;
- otherwise → **create**.

## Shared rules

- **Title.** Concise, specific, symptom- or outcome-focused (at most ~72 chars). Omit prefixes like `[Bug]` or `feat:` unless project instructions require them.
- **Body.** Assume an AI agent (as well as humans) will read this issue later to implement it. If the `brief:write` skill is available, invoke it first to guide the writing; otherwise keep it short, outcome-first (what and why, not how), with checkable criteria. Keep it easy to scan: plain language, short sentences, crisp bullets with the key point first, no walls of text. Scale length to the scope and omit empty sections:

  ```markdown
  ## Problem

  <!-- Symptom, where it happens, and cause if known; for a feature, the current gap and why it matters. -->

  ## Expected

  <!-- Desired behavior or outcome. -->

  ## Acceptance

  - [ ] <!-- Checkable criterion (observable behavior, test, or command). -->
  ```

  Optional sections—include only when they add non-obvious context:
  - `## Out of scope`: explicit boundaries to prevent scope creep (especially for sub-issues).
  - `## Context`: real material (error text, repro steps, doc page, parent/related issue `#<n>`). Leave design choices open unless already decided.

- **Labels.** Check existing labels with `gh label list --limit 100` before applying any—`gh` fails on unknown label names. Apply only labels that clearly fit or were requested; never invent new labels or assignees.
- **Verify, then report.** After `gh issue create` or `gh issue edit`, run `gh issue view <number> --json number,url,state,title,labels` and check it matches the intent (fix and repeat if not). Report the URL, title, and labels.

## Mode: create

- **Duplicate check.** Search open issues with `gh issue list --state open --search "<keywords>" --limit 10 --json number,title,url`. If a likely duplicate exists, show it and ask whether to update it instead of creating a new one.
- **Approval.** Issues notify watchers immediately, so show the proposed title, labels (if any), and body and wait for approval before running `gh issue create` (unless the user already approved the exact text). Pass the body via `--body-file - <<'EOF'`.

## Mode: update

- Fetch the current issue with `gh issue view <ref> --json number,url,state,title,body,labels,assignees,milestone`. If its state is `CLOSED`, warn and ask before editing.
- **Preserve manual edits.** Keep existing context, checked acceptance boxes, links, screenshots, and custom sections that are still accurate. Update only what became stale or missing; remove items only if explicitly requested or superseded.
- **Title.** Keep the current title if it still accurately describes the issue; do not churn it for cosmetic wording changes.
- **Labels.** Use `--add-label` / `--remove-label` so unrelated existing labels stay intact.
- **Approval.** If nothing changed, report that the issue is already up to date and stop. Otherwise, show a concise summary of the proposed changes and wait for approval before running `gh issue edit` (passing `--body-file - <<'EOF'` when the body changes).
