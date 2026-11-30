---
name: task-planning
description: >
  Perform domain ingestion, feasibility analysis, and architectural implementation planning for qumasoft-web.
  Use when analyzing a GitHub issue or ticket, settling trade-offs and domain invariants, drafting or refining plans in .claude/plans/, or when invoked via /task-planning.
allowed-tools: Read Glob Grep Bash Write
license: MIT
metadata:
  tags: [planning, analysis, architecture, qumasoft]
  related_skills: [plan-review, implementation, orchestrate]
---

# Task Planning & Feasibility Analysis

Perform domain ingestion, feasibility analysis, and architectural implementation planning for `qumasoft-web`.

## When to Use

- Analyzing a new GitHub issue or ticket before starting development.
- De-risking complex refactorings, architectural changes, or new feature requests.
- Settling trade-offs, behavioral symmetry, and domain invariants during task analysis.
- Drafting and refining `.claude/plans/<slug>.md`.

Do NOT use for:

- Writing code directly or executing implementation steps (use `implementation` with a Claude Code worker).
- Reviewing code changes (use dedicated review skills: `/quality-review`, `/forked-agent-review`).

## Prerequisites

- CLI tools available: `gh`, `git`.
- Working context: All planning artifacts belong inside the task's worktree (`$WORKTREE_PATH`). If operating from repo root, ensure the worktree exists and scope commands via `$WORKTREE_PATH`. If already inside the worktree, use `.`.
- Ensure artifact directories exist: `mkdir -p "$WORKTREE_PATH/.claude/plans" "$WORKTREE_PATH/.claude/reviews"`.

## Domain Wiki Reference Index

Consult `docs/wiki/index.md` or map requirements directly to the relevant domain page:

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

## Procedure

### 1. Ingest Task Requirements & Normalize Slug

- **Ticket-based task**:
  ```bash
  gh issue view <ticket> --json title,body,labels
  ```
  Extract user story, acceptance criteria, and reported symptoms.
  `SLUG="<ticket>"` (e.g. `1664`).
- **Non-ticket task / in-flight fix**:
  Assign a descriptive slug `SLUG="<task-slug>"` (e.g. `1664-replace-finalize-element`).
  Extract context from user instructions and git history (`git log -n 5`, `git diff HEAD~1`).
- Target plan file: `"$WORKTREE_PATH/.claude/plans/<slug>.md"`.
- **Collision Prevention Invariant**: All prompt, output, and analysis files MUST be isolated by `<slug>` (`/tmp/agent-*-<slug>*`) so parallel planning or worktree tasks never collide.

### 2. Phase A: Feasibility & Architectural Analysis

Analyze requirements against the codebase and domain wiki:

1. **Domain & Invariant Fit**: How does this interact with RBAC, data lifecycles (TARA/Assets), and existing contracts?
   - If touching database models (`libs/quma-server-common/src/lib/models`) or Mongo schemas (`libs/quma-server-database`), run `/db-models-check` (`npm run generate:db-models`) to detect schema drift upfront.
2. **Systemic & Functional Consistency**:
   - _Target Architecture_: Does the solution align with modern project standards (avoiding blind replication of legacy patterns)?
   - _Behavioral Symmetry_: Are statuses, validations, and permissions consistent with adjacent domain operations (e.g. single vs batch)?
   - _Ambient Context & Lifecycle_: How does the solution integrate with ambient modes (`readonly`, permissions, transactions) and state resets/teardown?
3. **Potential Conflicts / Gaps**: Are there conflicting features, missing data fields, or unhandled edge cases?
4. **Solution Strategies / Trade-offs**: If friction or ambiguities exist, formulate 1-3 viable architectural options with pros/cons.

### 3. Checkpoint & Clarification Loop

- If architectural trade-offs, ambiguities, or conflicts exist:
  - Translate technical findings into clear, accessible language focusing on system behavior and consequences.
  - Present structured options/trade-offs to the user before drafting the plan.
  - Await user steering on the preferred architectural path.

### 4. Phase B: Draft Implementation Plan

Save the plan directly to `"$WORKTREE_PATH/.claude/plans/<slug>.md"`:

**Pragmatic Step Decomposition Guidelines**:

- Balance granularity: Avoid monolithic "kitchen-sink" steps (e.g. mixing backend contracts, DB models, and dozens of frontend components into one step), but do not over-fragment into microscopic edits.
- Separate distinct architectural layers: Separate backend endpoints/services from frontend UI components where logical.
- Separate standard patterns from heavy custom logic: Core mechanisms vs consumers with complex custom behavior.
- Task size check: If the GitHub issue itself is massive, propose breaking it into sub-tickets instead of bloating a single plan.

For each step, include:

1. Clear objective and acceptance criteria.
2. Target files (`Target files: path/to/file1.ts`) as navigational hints only, no functions or lines; invoke the `brief:write` skill (Skill tool) before writing steps.
3. Key invariants & constraints to maintain.
4. Conventional Commit message (`feat(...)` or `fix(...)`).

### 5. Plan Audit Gate (for complex/large plans)

- Ensure `"$WORKTREE_PATH/.claude/reviews/"` exists: `mkdir -p "$WORKTREE_PATH/.claude/reviews"`.
- **Small / trivial plans** (1–2 steps, localized UI/style fix): proceed directly to user approval.
- **Large / complex plans** (3+ steps, cross-layer, DB/contracts, major refactor):
  - Run plan review:
    `/plan-review plan="$WORKTREE_PATH/.claude/plans/<slug>.md" target="$WORKTREE_PATH/.claude/reviews/<slug>-plan-review.json"`
  - Triage findings:
    - _Minor findings_: patch `"$WORKTREE_PATH/.claude/plans/<slug>.md"` directly.
    - _Critical findings / scope overload_: present task decomposition proposal to user.

### 6. User Plan Approval Gate

- Present the finalized (and verified) plan and target files to the user.
- **Hard Invariant**: The task worktree may be initialized upfront to anchor task artifacts (`$WORKTREE_PATH/.claude/plans/<slug>.md` and `$WORKTREE_PATH/.claude/reviews/`), but NEVER launch implementation coding or modify codebase source files until the plan has been audited and explicitly approved by the user.

---

## Cleanup

Clean temporary files strictly for this slug:

```bash
rm -f /tmp/agent-*-<slug>*
```

## Verification

- Confirm that `.claude/plans/<slug>.md` exists, contains concrete steps, target file hints, and acceptance criteria.
- Confirm user approval was explicitly received on the plan before triggering implementation.
