---
name: review-fix
description: >
  Runs an automated multi-angle code review and fix loop (up to 5 iterations) until all BLOCKER and WARNING
  findings are resolved, records decisions in .claude/deliver/solution.md and out-of-scope issues in
  .claude/deliver/out-of-scope.md. Use as the review stage of the task:deliver workflow or after an
  implementation based on .claude/deliver/solution.md. Do not use for a one-off review of a diff or PR
  (use the review plugin) or without an approved solution file: it starts paid workers.
allowed-tools: Read Glob Grep Bash Write Edit Skill
---

# Automated Review & Fix Loop

Run an iterative multi-angle review and remediation loop (up to 5 iterations) using `forked-review.mjs` (`review` plugin) in `--local` mode and headless `claude -p` worker(s).

Designed to run in an isolated subagent context so the main orchestrator stays clean.

## Core Rules

1. Loop exit condition: Repeat from `start_iteration` (default `1`) through `5` until 0 verified `BLOCKER`, 0 verified `WARNING`, and 0 decision-driven code changes remain, or iteration `5` is reached.
2. `NIT` handling: Fix useful, low-risk `NIT`s opportunistically in the same pass when fixing blockers/warnings, but never start a new iteration solely for `NIT`s.
3. Autonomous decisions: read `${CLAUDE_PLUGIN_ROOT}/references/decisions.md` (outcome first, must-escalate vs decide-autonomously, entry templates) at startup.
   - Always read `## Decisions` in `.claude/deliver/solution.md` first so already-settled decisions and rejected findings are respected.
   - Respond to new `[DECISION]` items autonomously, overriding the report's `"The author decides"` wording for all autonomous categories, and append every autonomous decision to `## Decisions`.
4. False positives: Because `consolidate` already verifies findings against the code, do not blindly re-open every cited file. Open `file:line` when a `BLOCKER`/`WARNING` looks questionable or contradicts `## Decisions`. If you reject a `BLOCKER` or `WARNING` as a false positive, never drop it silently — append it under `## Decisions` in `.claude/deliver/solution.md` with concrete code evidence.
5. Out-of-scope issues: Append all `[DEFERRED]` / pre-existing / unrelated issues to `.claude/deliver/out-of-scope.md` (deduplicated across iterations). Never include out-of-scope issues in a worker fix prompt.
6. **Never treat a broken review as clean**: Inspect both `<TMP_DIR>/review-iter-<i>.err` and `<TMP_DIR>/review-iter-<i>.md`. If any pass shows `error`, `nofile`, or `partial` in `.err`, or the report is empty / notes a consolidation turn-limit warning / contains `unverified` findings, do not return `status: clean` — recover or return `status: error`.

---

## Setup & Runner Discovery

1. Clean tree guard: run `"${CLAUDE_PLUGIN_ROOT}/scripts/clean-tree.sh"`. If it fails, return `status: error` with its message so worker changes never mix with pre-existing work.
2. Ensure `.claude/deliver` exists (`mkdir -p .claude/deliver`).
3. Each Bash call is a fresh shell, so shell variables never carry over. `<NAME>` in a command stands for a literal value recorded from earlier output; paste it in. Use the `<TMP_DIR>` path passed by the caller, or when invoked standalone run `"${CLAUDE_PLUGIN_ROOT}/scripts/tmp-dir.sh"` and record the printed path. Clear any stale review worker session pointer at startup: `rm -f <TMP_DIR>/review-session-id`.
4. Run `git rev-parse HEAD` and `git branch --show-current` and record the outputs as `<START_SHA>` and `<BRANCH>` (for the branch guard). Read `base_branch` from `.claude/deliver/solution.md` (if present and not already passed by the caller) and record it as `<BASE_BRANCH>`, stripping any leading `origin/`. If there is none, omit `--base` below so `forked-review.mjs` auto-detects the nearest parent branch.
5. Locate `forked-review.mjs`: run `"${CLAUDE_PLUGIN_ROOT}/scripts/find-review-runner.mjs"` and record the printed path as `<RUNNER>` (it prefers the installed `review` plugin, then the sibling checkout). If it fails, return `status: error` with its message (the `review` plugin, `review@claude-toolkit`, is required).

---

## Loop Procedure (Iteration `i` = `start_iteration` .. 5)

Read `${CLAUDE_SKILL_DIR}/references/resume.md` when invoked with `resume_report=true` (resuming after an escalation); its overrides take precedence over the steps below.

### Step 1: Run `forked-review.mjs` (`--local`)

Run from the worktree root. Always pass `--local` (so local commits are reviewed against base even if an older draft PR exists) and `--spec .claude/deliver/solution.md` (if it exists — this gives every pass both the technical solution and all `## Decisions` so settled choices are not re-flagged). Include `--base <BASE_BRANCH>` whenever it is known; `[...]` below marks that optional part (drop the brackets, or the whole part).

- Iteration 1 (full auto-angle review):
  ```bash
  node <RUNNER> prepare --local --spec .claude/deliver/solution.md [--base <BASE_BRANCH>]
  ```
- Iterations 2–5 (focused re-review on affected angles + `correctness`; full PR review happens later on the created PR):
  - Valid CLI angle slugs (exact values accepted by `forked-review.mjs`; `prepare` fails on unknown names — never copy prose or translated names from the consolidated report):
    `architecture`, `correctness`, `hygiene`, `reuse`, `rootcause`, `security`, `simplicity`
  - How to compute `<affected-angles>`: take the deduplicated union of:
    1. Valid CLI slugs for every angle that raised verified findings in iteration `i - 1`.
    2. Angles implicated by the fix diff itself (`git diff <BEFORE_SHA>..HEAD`, with `<BEFORE_SHA>` from Step 4 of the previous iteration): add `security` if auth, permissions, input validation, or secrets handling changed; `architecture` if public contracts, module boundaries, or data flow changed; `reuse` or `simplicity` if shared helpers or non-trivial abstractions were introduced. (If iteration `i - 1` had only `[DECISION]` items with no angle tags, derive angles from the fix diff.)
    3. `correctness` (always included).
  - Do not pass `--hint` together with `--angles` (`analyze.mjs` skips `analyze` and ignores `--hint` whenever `--angles` is given). If `affected_angles` is not available, omit `--angles` so `forked-review.mjs` runs a full auto-angle review.
  ```bash
  node <RUNNER> prepare --local --spec .claude/deliver/solution.md [--base <BASE_BRANCH>] \
    --angles "<affected-angles>,correctness"
  ```

Record `<REVIEW_SLUG>` from the `slug=...` output of `prepare`. If `prepare` fails with `nothing to review` or `ambiguous parent`, return `status: error` with the exact message so the caller/user can resolve it (e.g., pass `--base <branch>`).

Run `baseline` first, then `analyze` — always with `run_in_background` (long runs exceed the 2-minute Bash timeout) and checking the exit code of `baseline` before running `analyze`:

```bash
node <RUNNER> baseline <REVIEW_SLUG>
```
Then, if `baseline` succeeded, run `analyze` with `--keep` so the run directory remains intact until Step 2 verifies report integrity:
```bash
node <RUNNER> analyze <REVIEW_SLUG> --keep > <TMP_DIR>/review-iter-<i>.md 2> <TMP_DIR>/review-iter-<i>.err
```

- If `baseline` or `analyze` fails due to a transient error or rate limit, check the `.err` log. If resumable, run `resume` with `--keep` and `run_in_background`, redirecting stdout/stderr:
  ```bash
  node <RUNNER> resume <REVIEW_SLUG> --keep > <TMP_DIR>/review-iter-<i>.md 2> <TMP_DIR>/review-iter-<i>.err
  ```
- If unrecoverable, run `node <RUNNER> cleanup <REVIEW_SLUG>` and return `status: error` with the `.err` details.

### Step 2: Integrity Check & Triage

Read `<TMP_DIR>/review-iter-<i>.err`, `<TMP_DIR>/review-iter-<i>.md`, and `## Decisions` in `.claude/deliver/solution.md`:

1. Integrity check:
   - Inspect `<TMP_DIR>/review-iter-<i>.err` for any pass line with status `error`, `partial`, or `nofile`, and check `<TMP_DIR>/review-iter-<i>.md` for an empty report, the consolidation turn-limit warning (`> Warning: the consolidation hit its turn limit...`), or `unverified` findings.
   - If any angle failed (`nofile` / `error`) or `consolidate` was `partial`/truncated, retry once via `node <RUNNER> resume <REVIEW_SLUG> --keep > <TMP_DIR>/review-iter-<i>.md 2> <TMP_DIR>/review-iter-<i>.err` (with `run_in_background`) and re-check.
   - Note: `resume` reuses already-saved `.partial` angle reports, so if an angle pass itself is `partial` (or if `resume` still produces a degraded report), do not declare clean — run `node <RUNNER> cleanup <REVIEW_SLUG>` and either re-run from `prepare` (e.g., with higher `REVIEW_MAX_TURNS`) or return `status: error` with the `.err` details.
   - Once the integrity check passes, clean up the runner state immediately: `node <RUNNER> cleanup <REVIEW_SLUG>`.
2. Deferred / Out-of-Scope (`[DEFERRED]`):
   - Deduplicate against `.claude/deliver/out-of-scope.md` and append new items:
     ```markdown
     - [ ] `<file:line>` — <problem>
       Context: <why out of scope & suggested follow-up>
     ```
3. Decisions (`[DECISION]`):
   - Skip items already settled in `## Decisions` of `.claude/deliver/solution.md` and already reflected in current `HEAD` (from earlier phases or prior iterations).
   - Classify each remaining `[DECISION]` item using the Must escalate vs Decide autonomously taxonomy in `decisions.md` (overriding the report's `"The author decides"` wording for autonomous categories):
     - Collect all Must escalate items across the report. If any exist, return `status: escalate` with `escalation_items`, `next_iteration = i`, `iterations_completed = i - 1`, and `affected_angles` (from the prior iteration or current report, if any) — do not reset the 5-iteration budget and keep `<TMP_DIR>/review-iter-<i>.md` intact for the resumed pass.
     - For all Decide autonomously items, decide by the outcome-first priority and append to `## Decisions` in `.claude/deliver/solution.md` using the Review iteration template from `decisions.md`, and add any required code changes to the actionable fix list.
4. Actionable Findings (`BLOCKER`, `WARNING`, `NIT`):
   - Keep verified `BLOCKER` and `WARNING` items. If rejecting one as a false positive after checking `file:line`, append it to `## Decisions` in `.claude/deliver/solution.md` using the Rejected review finding template from `decisions.md`.
   - Include clean, useful `NIT`s only if there is already at least one `BLOCKER`, `WARNING`, or decision-driven fix to apply.

### Step 3: Check Exit Condition

- If there are 0 verified `BLOCKER`, 0 verified `WARNING`, and 0 decision-driven code changes:
  - Return `status: clean`!
- If `i == 5` and any verified `BLOCKER`, `WARNING`, or unapplied decision-driven code change remains:
  - Stop and return `status: max_iterations` with every remaining item listed in `remaining_findings` (on an escalation resume, follow `resume.md` instead). Never proceed to iteration 6.

### Step 4: Delegate Fixes to Headless `claude -p`

Invoke `Skill(brief:write)` once (if installed) to load its brief-writing rules.

1. Run `git rev-parse HEAD` and record the output as `<BEFORE_SHA>`.
2. Write an outcome-first fix brief to `<TMP_DIR>/prompt-fix-<i>.txt`:
   - Include only verified in-scope fixes (blockers, warnings, decision-driven changes, and opportunistic nits). Never include out-of-scope items. Passing verified review finding citations (`file:line`, problem, repro) is "real material" (per `brief:write`), while leaving the fix design to the worker.
   - Point to `.claude/deliver/solution.md` (including `## Decisions`) so the worker respects all settled choices.
   - Done when: Include the exact validation command(s) from `.claude/deliver/solution.md` that must pass before committing.
   - Boundaries: Explicitly state: **never stage or commit `.claude/deliver/`**.
   - Freedom & report: Pass on the outcome-first priority from `decisions.md`, make one atomic Conventional Commit (do not dictate the exact message text), and report any non-obvious choices in `decisions` / `summary`.

3. Run the worker with `run_in_background` (it blocks until the worker ends, longer than the 2-minute Bash timeout):
   ```bash
   "${CLAUDE_PLUGIN_ROOT}/scripts/run-worker.sh" --kind fix \
     --prompt <TMP_DIR>/prompt-fix-<i>.txt --out <TMP_DIR>/output-fix-<i> --session-file <TMP_DIR>/review-session-id
   ```
   - Default is a fresh session (clears `review-session-id`): use it on the first fix pass of Phase 3, so Phase 2's session and author bias are not inherited. On later fix iterations you may add `--continue` to resume the previous fix session (it resumes only if the prior fix ended cleanly).
   - The script prints a summary and saves it to `<TMP_DIR>/output-fix-<i>.summary.json`: `exit_code`, `subtype`, `is_error`, `session_id`, `total_cost_usd`, `structured_output`. It saves `review-session-id` only after a clean run. Exit 1 means the worker failed or its output is unusable.

4. Verify fix result:
   - Check the summary's `exit_code`, `is_error`, `subtype`, `structured_output.status`, and `checks_passed`.
   - Run `"${CLAUDE_PLUGIN_ROOT}/scripts/verify-commit.sh" <BRANCH> <BEFORE_SHA>` (branch guard, a commit exists, `.claude/deliver/` not committed, clean tree). Exit 1 means the worker switched branches or rewrote history: touch nothing and return `status: error` with the state it printed.
   - If the fix fails — never discard work (no `git reset --hard`, no `git clean`); the failed attempt's changes are evidence and a starting point for the retry:
     - If `.claude/deliver/` was committed, run `"${CLAUDE_PLUGIN_ROOT}/scripts/park-changes.sh" <BRANCH> <BEFORE_SHA>` (no stash message): `HEAD` moves back and every change stays staged.
     - Retry once on top of the current state with the error fed back: rerun `run-worker.sh` with `--resume <session_id from the failed summary>` and a new `--out` prefix, or use a fresh session if `--resume` is not possible (`subtype` was `error_max_turns` / `error_max_budget_usd`) and say in the brief what the failed attempt left behind (`git log --oneline <BEFORE_SHA>..HEAD`, `git status --short`).
     - If still failing, do not roll back: return `status: error` with details, `<BEFORE_SHA>`, and the current `git status --short`, so the user decides what to keep.
   - Append any additional non-obvious worker decisions to `## Decisions` in `.claude/deliver/solution.md`.
5. Continue to iteration `i + 1`.

---

## Handoff

Return a concise report matching `deliver`'s contract:
- `status`: `clean` | `max_iterations` | `escalate` | `error`
- `iterations_completed` and `next_iteration`
- `commits`: `git log --oneline <START_SHA>..HEAD`
- `remaining_findings`: any unresolved blockers/warnings/decisions (if `max_iterations`)
- `escalation_items`: critical decisions for the user (if `escalate`)
- `affected_angles`: comma-separated angles for the next focused re-review, if any (if `escalate`)
- `error_details`: failure context (if `error`)
- `decisions_added`: count/summary of entries added to `## Decisions` in `.claude/deliver/solution.md`
- `out_of_scope_count`: count of entries in `.claude/deliver/out-of-scope.md`
- `total_cost_usd`: estimated combined cost (review + fix workers)
