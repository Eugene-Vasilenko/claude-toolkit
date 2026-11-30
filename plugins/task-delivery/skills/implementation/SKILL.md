---
name: implementation
description: >
  Execute approved architectural plans step-by-step using Claude Code non-interactive sessions inside isolated Git worktrees.
  Use when implementing an approved plan from .claude/plans/, coding features/bugfixes in qumasoft-web via Claude Code subagents,
  or when invoked via /implementation.
allowed-tools: Read Glob Grep Bash Write
license: MIT
metadata:
  tags: [implementation, coding, claude-code, git-worktree, qumasoft]
  related_skills: [task-planning, orchestrate, review-fix, write-brief]
---

# Claude Code Implementation

Execute approved architectural plans step-by-step using Claude Code non-interactive sessions (`claude -p`) strictly for routine coding inside isolated Git worktrees with atomic commits and automated recovery loops.

## Role & Invariants

- **Claude Code Worker Role**: Pure routine coding executor. The worker implements the assigned step, runs local verification (lint/build), and creates an atomic commit. It does not plan architecture, conduct multi-angle code reviews, or manage worktree lifecycles.
- **Root-Anchored Session**: The orchestrator session stays permanently anchored to `${CLAUDE_PROJECT_DIR}`. Commands inside worktrees are executed via subshell scoping: `(cd "$WORKTREE_PATH" && ...)`.
- **Session Continuity**: Step 1 initializes the headless worker session and saves the id to `/tmp/agent-session-<slug>`; subsequent steps MUST continue via `--resume "$(cat /tmp/agent-session-<slug>)"`.

## When to Use

- Implementing an approved plan from `.claude/plans/<ticket>.md`.
- Coding features, bugfixes, or refactorings in `qumasoft-web` via Claude Code subagent.
- Running iterative coding and validation steps.

Do NOT use for:

- Initial task analysis or architectural planning (handled by Lead Orchestrator in `orchestrate` / `task-planning`).
- Direct 1-line trivial fixes, repo scripts (`npm run i18n:update`), or formatting (orchestrator applies directly).
- Code review (use dedicated review skills: `/quality-review`, `/forked-agent-review`).

## Prerequisites

- CLI tools available: `claude` (v2.1.259+ for `--permission-prompts`), `git`, `npm`, `jq`, `timeout`.
- Plan exists: `$WORKTREE_PATH/.claude/plans/<slug>.md` with defined Phase B steps and user approval.
- Worktree created via `npm run gh-utils -- branch <ticket> -w -y` (or pre-existing).
- Ensure worktree directories exist: `mkdir -p "$WORKTREE_PATH/.claude/plans" "$WORKTREE_PATH/.claude/reviews"`.

---

## Procedure

### 1. Worktree Preparation & Slug Normalization

- **Worktree Detection & Slug Normalization**:
  - If worktree was already initialized during planning, use `WORKTREE_PATH` directly.
  - If starting from a new ticket without prior worktree:
    Run from repository root:
    ```bash
    npm run gh-utils -- branch <ticket> -w -y
    ```
    Extract `WORKTREE_PATH` from output (e.g. `${CLAUDE_PROJECT_DIR}/worktrees/<branch-name>`).
  - **Pre-existing Worktree**:
    If the worktree already exists or the session is already inside it, detect and use it directly:
    `WORKTREE_PATH="${CLAUDE_PROJECT_DIR}/worktrees/<folder-name>"`
    `SLUG="$(basename "$WORKTREE_PATH")"`
  - Ensure artifact directories exist in worktree:
    ```bash
    mkdir -p "$WORKTREE_PATH/.claude/plans" "$WORKTREE_PATH/.claude/reviews"
    ```
  - **Multi-Worktree Invariant**: Every temporary prompt, output, and recovery file MUST include `<slug>` (`/tmp/agent-*-<slug>*`) to prevent collisions when multiple worktrees run in parallel.

### 2. Step Delegation to Claude Code

For each step in Phase B of the plan:

1. **Formulate Task-Isolated Prompt**:
   First invoke the `write-brief` skill (Skill tool). Write `/tmp/agent-prompt-<slug>-step-<N>.txt` following it (short, outcome-first, worker keeps implementation freedom):
   - State _what_ must be achieved and the acceptance criteria; point to the plan step instead of copying it.
   - Target files only as a hint when the plan names them; do not list functions or lines.
   - Ask the worker to validate (`npm run lint`, relevant build) and make one atomic Conventional Commit; do not dictate the message text.

2. **Execute Claude Code in Worktree (with Session Continuity)**:
   Every worker call uses the same guards: `timeout` (hang), `--max-turns` and `--max-budget-usd` (runaway loop/cost), `--permission-mode auto --permission-prompts none` (no prompts, no bypass), `--output-format json` with `--json-schema` (machine-readable result). Defaults: `WORKER_TIMEOUT=1800` s, `--max-turns 60`, `--max-budget-usd 5`; raise only for a big step.

   The session id lives in `/tmp/agent-session-<slug>` (each Bash call is a fresh shell, so a variable would be lost). Result schema (define `SCHEMA` and `JQ` again in every Bash call):

   ```bash
   SCHEMA='{"type":"object","required":["status","summary"],"properties":{"status":{"enum":["done","blocked"]},"commit":{"type":"string"},"checks_passed":{"type":"boolean"},"summary":{"type":"string"},"blockers":{"type":"array","items":{"type":"string"}}}}'
   JQ='(if type=="array" then .[-1] else . end)'
   ```

   - **Step 1 (start session, save id)**:

     ```bash
     (cd "$WORKTREE_PATH" && timeout 1800 claude -p "$(cat /tmp/agent-prompt-<slug>-step-1.txt)" \
       --output-format json --json-schema "$SCHEMA" --max-turns 60 --max-budget-usd 5 \
       --permission-mode auto --permission-prompts none </dev/null > /tmp/agent-output-<slug>-step-1.json 2>/tmp/agent-output-<slug>-step-1.err)
     jq -r "$JQ | .session_id" /tmp/agent-output-<slug>-step-1.json > /tmp/agent-session-<slug>
     ```

   - **Subsequent steps (`--resume`)**:

     ```bash
     (cd "$WORKTREE_PATH" && timeout 1800 claude -p "$(cat /tmp/agent-prompt-<slug>-step-<N>.txt)" \
       --resume "$(cat /tmp/agent-session-<slug>)" \
       --output-format json --json-schema "$SCHEMA" --max-turns 60 --max-budget-usd 5 \
       --permission-mode auto --permission-prompts none </dev/null > /tmp/agent-output-<slug>-step-<N>.json 2>/tmp/agent-output-<slug>-step-<N>.err)
     ```

   - **Read the result**: `jq "$JQ | {subtype, is_error, total_cost_usd, structured_output}" /tmp/agent-output-<slug>-step-<N>.json`.
     - `structured_output.status == "done"` and `checks_passed == true`: go to step 3.
     - `blocked`, `is_error`, `subtype` other than `success` (turn/budget limit), or `timeout` exit code 124: go to Fault Tolerance.
     - `structured_output` missing (schema ignored with `--resume` on this CLI version): fall back to step 3 checks only and note it in the report.
   - Sum `total_cost_usd` over all steps for the final report.

3. **Verify Step Completion**:
   In the worktree, verify:
   ```bash
   (cd "$WORKTREE_PATH" && git log -1 --oneline && git status --short)
   ```
   Confirm clean working tree and proper commit message before proceeding to the next step.

---

## Fault Tolerance & Recovery Loop

If a step fails or errors out:

1. **Attempt 1 — In-Session Fix**:
   Feed `blockers` / the error back in the same session (same guards and schema as above):

   ```bash
   (cd "$WORKTREE_PATH" && timeout 1800 claude -p "Fix the following failure: $(cat /tmp/agent-err-<slug>.txt)" \
     --resume "$(cat /tmp/agent-session-<slug>)" \
     --output-format json --json-schema "$SCHEMA" --max-turns 60 --max-budget-usd 5 \
     --permission-mode auto --permission-prompts none </dev/null > /tmp/agent-output-<slug>-retry.json 2>/tmp/agent-output-<slug>-retry.err)
   ```

2. **Attempt 2 — Session Fork & Reset**:
   If the fix attempt fails, hits a turn/budget limit, times out, or thrashes:
   - Discard broken uncommitted changes in the worktree:
     ```bash
     (cd "$WORKTREE_PATH" && git reset --hard HEAD)
     ```
   - Fork from the session with explicit guidance on the root cause (same guards plus `--fork-session`; save the new id to `/tmp/agent-session-<slug>`):
     ```bash
     (cd "$WORKTREE_PATH" && timeout 1800 claude -p "$(cat /tmp/agent-recovery-<slug>.txt)" \
       --resume "$(cat /tmp/agent-session-<slug>)" --fork-session \
       --output-format json --json-schema "$SCHEMA" --max-turns 60 --max-budget-usd 5 \
       --permission-mode auto --permission-prompts none </dev/null > /tmp/agent-output-<slug>-recovery.json 2>/tmp/agent-output-<slug>-recovery.err)
     jq -r "$JQ | .session_id" /tmp/agent-output-<slug>-recovery.json > /tmp/agent-session-<slug>
     ```
3. Still failing: stop and escalate to the user. Never raise limits automatically.

## Verification

- `git status` in the worktree is clean.
- `git diff --check` passes with no whitespace or conflict errors.
- Every logical step has a corresponding atomic commit.
- Relevant validation checks pass (`npm run lint`, `npx nx build <project>`).
- Temporary files `/tmp/agent-*-<slug>*` are deleted (strictly scoped to this task).
