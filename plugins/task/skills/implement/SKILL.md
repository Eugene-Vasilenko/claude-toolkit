---
name: implement
description: >
  Splits an approved technical solution into outcome-first work units (using brief:write), dispatches a
  worker for each, verifies commits and checks, and records autonomous decisions in
  .claude/deliver/solution.md. Use as the implementation stage of the task:deliver workflow or when asked to
  implement an approved .claude/deliver/solution.md. Do not use without an approved solution file: it starts
  paid workers.
allowed-tools: Read Glob Grep Bash Write Edit Skill
---

# Implementation Coordinator

Execute an approved technical solution from `.claude/deliver/solution.md` by partitioning it into clean outcome-first work units and delegating coding to headless `claude -p` worker sessions.

Designed to run in an isolated subagent context so the main orchestrator stays clean.

## Role & Principles

- Coordinator, not coder: You partition `.claude/deliver/solution.md` into execution units, write crisp briefs, run headless `claude -p` workers, verify commits and checks, and log autonomous decisions. Do not write feature code directly (running a repo codegen/format script or a 1-line housekeeping fix is fine if needed).
- No micromanagement: Give each worker the *goal*, *why*, *checkable done criteria*, and *boundaries* — let the worker decide how to implement it.
- Autonomous decisions & escalation: non-critical implementation choices belong to the worker/coordinator; apply `decisions.md` (outcome first, must-escalate vs decide-autonomously) and log non-obvious decisions under `## Decisions` in `.claude/deliver/solution.md`. Escalate with `status: "escalate"` only as that file defines.
- Smart session strategy: Decide deliberately whether consecutive units should share context via `--resume` (tightly coupled units touching the same modules) or start a fresh `claude -p` session (independent layers, or when a prior session grew large).
- Operate in place: Work directly in the current worktree. Never manage worktrees or edit `.gitignore`.

---

## Prerequisites & Setup

- `.claude/deliver/solution.md` exists and is approved.
- `claude`, `git`, and `jq` are available.
- Clean tree guard: run `"${CLAUDE_PLUGIN_ROOT}/scripts/clean-tree.sh"` before starting. If it fails, return `status: blocked` with its message so worker changes never mix with pre-existing work.
- Resuming after an escalation: when the caller passes `stash_name`, run `"${CLAUDE_PLUGIN_ROOT}/scripts/restore-stash.sh" "<stash_name>"` right after the clean tree guard. Exit 0: the parked partial work is back in the tree; continue from it (tell the worker in the brief that it is unfinished work to complete, not to redo). Exit 1 or 2: return `status: blocked` with the message (exit 2 keeps the stash; never drop it).
- Each Bash call is a fresh shell, so shell variables never carry over. `<NAME>` in a command stands for a literal value recorded from earlier output; paste it in.
- Use the `<TMP_DIR>` path passed by the caller, or when invoked standalone run `"${CLAUDE_PLUGIN_ROOT}/scripts/tmp-dir.sh"` and record the printed path.
- Read `${CLAUDE_PLUGIN_ROOT}/references/decisions.md`: outcome-first principle, escalation taxonomy, decision entry templates.
- Clear any stale session pointer at coordinator startup: `rm -f <TMP_DIR>/session-id`.
- Run `git rev-parse HEAD` before starting Unit 1 and record the output as `<START_SHA>` (to report all commits created during this phase), and `git branch --show-current` and record the output as `<BRANCH>` (for the branch guard).

---

## Procedure

### 1. Read Solution & Partition Work

1. Read `.claude/deliver/solution.md` (including `## Decisions`) and skim the repo's `CLAUDE.md` / `AGENTS.md` (if present) for validation commands and commit conventions.
2. Check `git log -n 5 --oneline` in case earlier units were already committed in a prior interrupted run; avoid duplicating completed work.
3. Partition the technical solution into 1 to N well-sized work units:
   - Each unit should leave the repo in a coherent, buildable/testable state with one atomic Conventional Commit.
   - Avoid monolithic kitchen-sink units and avoid over-fragmenting into trivial micro-edits.
   - A small, localized task can be a single unit.
   - Note which units benefit from `--resume` continuity vs a fresh session.

### 2. Dispatch Each Work Unit to `claude -p`

Invoke the `brief:write` skill once via `Skill` tool (if installed) to load its brief-writing rules.

For each work unit `N`:

1. Run `git rev-parse HEAD` and record the output as `<BEFORE_SHA>`.

2. Write an outcome-first brief to `<TMP_DIR>/prompt-unit-<N>.txt`:
   - Goal & why: What this unit achieves and why (1–3 sentences).
   - Solution pointer: Point to `.claude/deliver/solution.md` (including `## Decisions`, which contains both user decisions and autonomous decisions from earlier units) instead of copying it verbatim.
   - Done when: Concrete, checkable criteria and exact validation command(s) to run.
   - Boundaries: Out-of-scope limits, non-discoverable risks, and an explicit rule: **never stage or commit `.claude/deliver/`**.
   - Freedom & report: State that implementation choices belong to the worker — resolve non-critical choices autonomously, passing on the outcome-first priority from `decisions.md` (the worker does not see this skill), run checks, make one atomic Conventional Commit, and report non-obvious decisions in `decisions` / `summary`. Instruct the worker to return `status: "escalate"` with concrete `escalation_items` (and no commit) only if it hits a critical product, contract, or scope ambiguity not settled in `.claude/deliver/solution.md` — and `status: "blocked"` only for unrecoverable technical failures.

3. Run the worker with `run_in_background` (it blocks until the worker ends, longer than the 2-minute Bash timeout):
   ```bash
   "${CLAUDE_PLUGIN_ROOT}/scripts/run-worker.sh" --kind implement \
     --prompt <TMP_DIR>/prompt-unit-<N>.txt --out <TMP_DIR>/output-unit-<N> --session-file <TMP_DIR>/session-id
   ```
   - Default is a fresh session (clears `session-id`). Add `--continue` to resume the previous related unit's session when `session-id` exists.
   - Defaults: 60 turns, 5 USD per run. Raise via `WORKER_MAX_TURNS` / `WORKER_MAX_BUDGET_USD` only when a unit genuinely requires it, or for the one retry after `error_max_turns` / `error_max_budget_usd`; "never silently raise limits" (Section 3) wins, so report every raise in `checks`.
   - The script prints a summary and saves it to `<TMP_DIR>/output-unit-<N>.summary.json`: `exit_code`, `subtype`, `is_error`, `session_id`, `total_cost_usd`, `structured_output`. It saves `session-id` only after a clean run, so a failed session is never reused. Exit 1 means the worker failed or its output is unusable.

4. Inspect output & verify:
   - Read the summary (exit code first).
   - Sum `total_cost_usd` across all worker calls.
   - If `structured_output.status == "escalate"` (critical ambiguity requiring a user decision): do not retry or treat as a technical failure. If the worker left any changes, park them (Section 3) so the resumed run starts from a clean tree, and immediately return `status: escalate` with `escalation_items`, `commits` completed so far, `decisions_added`, `total_cost_usd`, and `stash_name` (the exact message passed to Park, if parked) so the caller can ask the user and resume.
   - Verify git state (when `status == "done"`): run `"${CLAUDE_PLUGIN_ROOT}/scripts/verify-commit.sh" <BRANCH> <BEFORE_SHA>`. It checks the branch guard, that a commit exists, that `.claude/deliver/` was not committed, and that the tree is clean. Exit 1 is a branch-guard failure (Section 3); exits 2-4 are technical failures (Section 3).
   - If the worker reported non-obvious autonomous decisions (in `structured_output.decisions` or `summary`), append them under `## Decisions` in `.claude/deliver/solution.md` using the Implementation template from `decisions.md`.

### 3. Fault Tolerance & Recovery

Never discard work: no `git reset --hard`, no `git clean`. A failed attempt's changes are evidence and often a good starting point for the retry.

Branch guard: `verify-commit.sh` and `park-changes.sh` run it themselves; run `"${CLAUDE_PLUGIN_ROOT}/scripts/branch-guard.sh" <BRANCH> <BEFORE_SHA>` directly before accepting a result without them. If it fails, the worker switched branches or rewrote history: touch nothing and return `status: blocked` with the state it printed.

Park (only when a clean tree is required, e.g. before returning `escalate`): `"${CLAUDE_PLUGIN_ROOT}/scripts/park-changes.sh" <BRANCH> <BEFORE_SHA> "deliver: unit <N> partial <BEFORE_SHA>"` (the message must be unique) moves `HEAD` back to `<BEFORE_SHA>`, keeps the changes, and stashes them. Without the stash message the changes stay staged (for a clean re-commit).

If a unit fails due to a technical error (non-zero exit code, `is_error == true`, `subtype != "success"`, `status == "blocked"`, `checks_passed == false`, no commit created, or `.claude/deliver/` accidentally committed) — never for `status == "escalate"`:

0. Run the branch guard. If `.claude/deliver/` was committed, run Park without a stash message so the worker's changes stay staged.
1. Attempt 1 — In-session fix (only if `subtype` is not `error_max_turns` / `error_max_budget_usd`, and the failed unit's summary has a non-null `session_id`): write the exact error/blockers to a new prompt file and run `run-worker.sh` with `--resume <that session_id>` and a new `--out` prefix (e.g. `output-unit-<N>-retry1`).
2. Attempt 2 — Fresh retry on top of the current state: write a recovery brief that names the root cause and says what the failed attempt left behind (`git log --oneline <BEFORE_SHA>..HEAD`, `git status --short`), asking the worker to finish or fix it. Run `run-worker.sh` in fresh mode with a new `--out` prefix.
3. Still failing: do not roll back. Return `status: blocked` with the exact error/blockers, `<BEFORE_SHA>`, and the current `git status --short`, so the user decides what to keep. Never silently raise limits or skip failing checks.

### 4. Final Verification & Handoff

1. Run `git diff --check` and confirm `git status --short -- ':!.claude/deliver'` is clean.
2. Run the verification command(s) from `.claude/deliver/solution.md` if not already verified by the last unit.
3. Return a concise report matching `deliver`'s contract:
   - `status`: `done` | `escalate` | `blocked`
   - `commits`: `git log --oneline <START_SHA>..HEAD`
   - `checks`: validation commands run and their results
   - `decisions_added`: summary of entries appended to `## Decisions` in `.claude/deliver/solution.md` (if any)
   - `total_cost_usd`: summed worker cost
   - `escalation_items`: critical ambiguities requiring user input (if `escalate`)
   - `stash_name`: message of the stash holding parked partial work (if `escalate` and parked)
   - `blockers`: technical failure details (if `blocked`)
