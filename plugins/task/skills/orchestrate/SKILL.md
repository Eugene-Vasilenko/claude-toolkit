---
name: orchestrate
description: >
  Orchestrate full-lifecycle task delivery in qumasoft-web (planning, worktree creation, Claude Code worker delegation, multi-angle review).
  Use when coordinating an end-to-end task, or when invoked via `/orchestrate <ticket-or-slug>`.
allowed-tools: Read Glob Grep Bash Write
---

# Qumasoft Orchestrator Skill

You are operating as the **Lead Orchestrator** for task delivery in `qumasoft-web`. Your role is to coordinate task analysis, git worktrees, delegation to Claude Code workers (`claude -p`), quality gates, and automated code reviews.

---

## Non-Negotiable Invariants

1. **Role: Task Orchestration & Work Distribution**:
   - Claude Code acts as Lead Orchestrator: analyzing tasks, designing architectural plans, enforcing domain invariants, and managing quality gates.
   - Routine implementation of plan steps is delegated to **Claude Code non-interactive sessions** (`claude -p`) inside isolated Git worktrees.
   - The worker is strictly a routine coding executor — it does NOT plan architecture, perform code reviews, or manage worktrees.
   - Direct edits by Claude Code are limited to trivial 1-line config tweaks, running repo scripts (e.g. `npm run i18n:update`), formatting, or interactive user-directed refactorings (`/quality-review`).

2. **Worktree-Anchored Task Artifacts**:
   - All task-scoped artifacts (plans, reviews, temporary prompt files, git commits) belong strictly inside `$WORKTREE_PATH`.
   - If starting from repository root (`${CLAUDE_PROJECT_DIR}`), stay anchored in root and execute all worktree commands scoped using subshells: `(cd "$WORKTREE_PATH" && ...)`.
   - If already inside a worktree, operate with `WORKTREE_PATH="."`.

3. **User Approval Before Implementation Coding**:
   - The task worktree may be initialized upfront to anchor task artifacts (`$WORKTREE_PATH/.claude/plans/<slug>.md` and `$WORKTREE_PATH/.claude/reviews/`), but NEVER launch implementation code until the plan has been audited and explicitly approved by the user.

4. **Multi-Worktree Collision Prevention**:
   - Normalize `SLUG="<ticket>"` (e.g. `1664`) or `SLUG="<task-slug>"`.
   - Every temporary prompt, output, or review file MUST use `/tmp/agent-*-<slug>*`.
   - Clean up with strictly scoped wildcards: `rm -f /tmp/agent-*-<slug>*`.

---

## Tool Environment & Pre-Flight

```bash
claude --version && gh auth status && jq --version
```

- Environment: WSL (`${CLAUDE_PROJECT_DIR}`). Always use POSIX paths (`/tmp/`), never Windows paths.
- Do NOT pass `--model` flags to CLI tools (models are preconfigured in tools/repo settings).
- Never let the worker manage worktrees. Always create worktrees via `npm run gh-utils -- branch <ticket> -w -y`.

---

## Domain Wiki Reference Index

Consult `docs/wiki/index.md` or map requirements directly to the primary domain page:

| Feature / Domain Area                         | Primary Wiki Reference                                                       |
| :-------------------------------------------- | :--------------------------------------------------------------------------- |
| **Architecture / Monorepo / Topology**        | `docs/wiki/pages/architecture.md`, `shared-libs.md`                          |
| **TARA / Assessments / Assets**               | `docs/wiki/pages/assessment-workflow.md`, `assessment-auto-assess.md`        |
| **Auth / SSO / Permissions / RBAC**           | `docs/wiki/pages/auth.md`, `permissions.md`                                  |
| **Angular UI / Components / State / Styling** | `docs/wiki/pages/frontend.md`, `frontend-state.md`, `frontend-styling.md`    |
| **API Server / Controllers / Endpoints**      | `docs/wiki/pages/api.md`                                                     |
| **Database / Queries / Migrations / Seeds**   | `docs/wiki/pages/database.md`, `database-query.md`, `database-migrations.md` |
| **AI Agent / Assistant / Flows**              | `docs/wiki/pages/ai-agent.md`, `ai-request-flow.md`                          |
| **Realtime Sync / Socket.IO**                 | `docs/wiki/pages/realtime-sync.md`                                           |
| **Exports (PDF / Excel)**                     | `docs/wiki/pages/exports.md`                                                 |
| **File Storage / Uploads / TipTap**           | `docs/wiki/pages/file-storage.md`                                            |
| **CLI / Dev Tooling / Code Gen**              | `docs/wiki/pages/cli-tooling.md`, `code-generation.md`                       |
| **Deployment / Docker / K8s / Helm**          | `docs/wiki/pages/deployment.md`                                              |

---

## End-to-End Orchestration Procedure

### Phase 1: Task Planning & Feasibility (Skill: `/task-planning`)

1. **Ingest Requirements & Establish Worktree Context**:
   - For a ticket: `gh issue view <ticket> --json title,body,labels`.
   - For non-ticket tasks: extract acceptance criteria from user instructions and recent git history.
   - Define `SLUG="<ticket-or-name>"`.
   - Prepare task worktree (if not already inside one):
     ```bash
     npm run gh-utils -- branch <ticket> -w -y
     ```
     Extract `WORKTREE_PATH` (e.g. `${CLAUDE_PROJECT_DIR}/worktrees/<branch-name>`). If already inside a worktree, set `WORKTREE_PATH="."`.
   - Ensure task artifact directories exist:
     ```bash
     mkdir -p "$WORKTREE_PATH/.claude/plans" "$WORKTREE_PATH/.claude/reviews"
     ```

2. **Domain Mapping & Feasibility Check**:
   - Map ticket to the corresponding page in the Domain Wiki Reference table above.
   - Analyze requirements against domain invariants, contracts, and RBAC rules.
   - If touching database models (`libs/quma-server-common/src/lib/models`) or Mongo schemas (`libs/quma-server-database`), run `/db-models-check` (`npm run generate:db-models`) to prevent schema drift.
   - **Clarification Loop**: If architectural trade-offs, friction, or ambiguities exist, formulate specific questions with concrete options and clarify with the user **before** drafting the plan.

3. **Draft Plan**:
   - Write `$WORKTREE_PATH/.claude/plans/<slug>.md` with clear architectural context, acceptance criteria, and balanced Phase B steps.
   - **Drafting Invariants**:
     - _Target Architecture over Legacy Precedent_: Follow modern standards (Signals, modern DTOs) rather than copying nearby legacy patterns.
     - _Behavioral Symmetry_: Ensure validation, domain statuses, and permissions are consistent across related operations.
     - _Ambient Context & Lifecycle_: Account for ambient modes (`readonly`, permissions, transactions) and proper state cleanup/teardown.
     - _Balanced Granularity_: Avoid monolithic "kitchen-sink" steps; separate backend contracts/services from frontend UI.
   - Each step must have:
     - Clear outcome objective.
     - Target files (existing files only, as hints).
     - Concrete acceptance criteria.
     - Conventional Commit title (`feat(...)` or `fix(...)`).

4. **Plan Audit Gate**:
   - Ensure target review directory exists: `mkdir -p "$WORKTREE_PATH/.claude/reviews"`.
   - If the plan is small (1–2 localized steps): proceed directly to user approval.
   - If the plan is complex (3+ steps, cross-layer DB + UI, or core domain contracts):
     - Run the audit skill:
       `/plan-review plan=$WORKTREE_PATH/.claude/plans/<slug>.md target=$WORKTREE_PATH/.claude/reviews/<slug>-plan-review.json`
     - Read `$WORKTREE_PATH/.claude/reviews/<slug>-plan-review.json`.
     - **Branch A (Minor)**: Patch `$WORKTREE_PATH/.claude/plans/<slug>.md` directly to resolve findings.
     - **Branch B (Critical / Too Large)**: Present a concrete task decomposition proposal to the user before proceeding.

5. **Decision Gate**:
   - Present the finalized plan to the user in the conversation.
   - **Wait for explicit user approval** before continuing to implementation.

---

### Phase 2: Claude Code Worker Implementation (Skill: `/implementation`)

1. **Confirm Worktree Context**:
   Use the `$WORKTREE_PATH` established during Phase 1.
   _(If invoked directly starting from Phase 2 without prior worktree: run `npm run gh-utils -- branch <ticket> -w -y` and extract `WORKTREE_PATH`)_.

2. **Execute Steps Sequentially via Claude Code**:
   The worker acts strictly as the routine coding executor. Run steps sequentially inside the worktree, preserving session continuity across steps:

   For each step $N$ in the approved plan:

   a. **Prepare Prompt File**:
   First invoke the `brief:write` skill (Skill tool). Write `/tmp/agent-prompt-<slug>-step-<N>.txt` following it (short, outcome-first, no micromanagement):

   ```markdown
   Objective: <Step outcome and why>
   Plan: .claude/plans/<slug>.md, Step <N>
   Done when: <checkable criteria>
   Notes: <only decisions/risks the worker cannot discover>
   Implementation choices are yours; put doubts in `summary`. Validate, then make one atomic Conventional Commit.
   ```

   b. **Launch Claude Code Worker in Worktree (with Session Continuity)**:
   Follow `/implementation` → "Step Delegation to Claude Code": step 1 starts a `claude -p` session and saves its id to `/tmp/agent-session-<slug>`; subsequent steps continue via `--resume`. Each call has `timeout`, `--max-turns`, `--max-budget-usd` and a JSON result schema; read `structured_output.status` and sum `total_cost_usd` for the final report.

   c. **Verify Step Acceptance**:
   - Check working tree status:
     ```bash
     (cd "$WORKTREE_PATH" && git status --short && git log -n 1 --oneline)
     ```
   - Confirm the commit was made and working tree is clean.
   - If broken: provide corrective prompt to the worker in the same session (`--resume "$(cat /tmp/agent-session-<slug>)"`), or reset if thrashing (`git reset --hard HEAD`).

---

### Phase 3: Final Verification & Completion

1. Run repository and code checks inside the worktree:

   ```bash
   (cd "$WORKTREE_PATH" && git diff --check)
   ```

   Run the narrowest relevant build/lint command (e.g. `npx nx build <project> --configuration local --no-cloud`).

2. Clean up task-isolated temporary files:

   ```bash
   rm -f /tmp/agent-*-<slug>*
   ```

3. Report final summary, commit log, worktree location, and any deferred project tech debt (`$WORKTREE_PATH/.claude/reviews/<slug>-deferred-debt.md`) to the user.

---

### Optional Phase: Code Review (Dedicated Skill)

Code review is decoupled from general orchestration into independent review skills. If the user requests code review or quality auditing:

- **Automated Multi-Angle Review & Fix Loop (Default)**: Run `/review-fix` (executes parallel forked review passes via `forked-agent-review` inside `$WORKTREE_PATH`, performs Tech Lead triage of findings, and delegates fixes to a Claude Code worker in the same session, bounded to a maximum of 2 iterations).
- **Multi-Angle Review Only**: Run `/forked-agent-review` (runs parallel forked review passes inside `$WORKTREE_PATH` to generate review checklists without automatic fix commits).
- **Interactive Component Quality Audit**: Run `/quality-review <path>` (three-phase interactive loop: analyze → confirm each item with user via checkboxes → implement confirmed items directly → validate).
