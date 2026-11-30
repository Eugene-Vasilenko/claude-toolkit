---
name: review-fix
description: >
  Coordinate multi-angle code reviews, triage architectural findings, and drive automated fix remediation via a Claude Code worker within qumasoft-web worktrees.
  Use when conducting a post-implementation quality gate, reviewing in-flight branches against standards, triaging review feedback, or when invoked via /review-fix.
allowed-tools: Read Glob Grep Bash Write
license: MIT
metadata:
  tags: [code-review, triage, quality-gate, claude-code, qumasoft]
  related_skills: [forked-agent-review, implementation, orchestrate]
---

# Multi-Angle Review & Fix Loop

Coordinate multi-angle code reviews using Claude Code native skills, triage findings with a high architectural bar, and drive automated remediation via a Claude Code worker (`claude -p`) within `qumasoft-web` worktrees.

## Role & Invariants

- **Claude Role**: Conducts all review angles, triages findings, filters noise, and formulates actionable checklists.
- **Claude Code Worker Role**: Pure routine fix executor. The worker receives the triaged checklist in the **same implementation session** (`--resume "$(cat /tmp/agent-session-<slug>)"`) and creates an atomic fix commit.
- **Decoupled Execution**: This skill can be invoked independently after implementation whenever multi-angle QA is desired.

## When to Use

- Post-implementation quality gate before opening a PR or merging.
- Reviewing an in-flight branch or worktree against codebase standards and invariants.
- Triaging review feedback and driving automated fix commits via the Claude Code worker.

Do NOT use for:

- Writing original features or plans (use `task-planning` and `implementation`).
- Pure exploratory code audits without intent to fix (use `/quality-review`).

## Prerequisites

- Worktree exists and implementation steps are committed.
- CLI tools available: `claude`, `git`.
- Implementation session id in `/tmp/agent-session-<slug>` (see `implementation` skill).
- Target reviews directory exists in worktree: `mkdir -p "$WORKTREE_PATH/.claude/reviews"`.
- Review skills available in `.claude/skills/review-<angle>/`.

---

## Procedure

### 0. Multi-Worktree Collision Prevention & Slug Normalization

When multiple worktrees or tasks run simultaneously, isolate all temporary files and sessions by deriving a normalized `SLUG`:

- **Review slug**: use the slug printed by `forked-agent-review` `prepare` (`pr<N>` or the branch name) for everything under `.claude/reviews/`, so reports, cleanup and the deferred-debt file share one name.
- **Implementation slug** (`/tmp/agent-*-<slug>*`, session id): the one from the `implementation` skill (ticket or `basename "$WORKTREE_PATH"`).
- **Isolation Invariant**: Every temporary file in `/tmp/` MUST contain its slug (`/tmp/agent-*-<slug>*`).

### 1. Execute Multi-Angle Review (`forked-agent-review`)

Execute review passes using the procedure defined in `forked-agent-review`:

1. Select 1 to 4 review angles adaptively matching the diff scope (`correctness`, `rootcause`, `reuse`, `hygiene`, `simplicity`, `architecture`, `security` per `forked-agent-review` matrix).
2. Run baseline session warm-up and selected review passes (baseline first, then angles in parallel per `forked-agent-review`) inside `$WORKTREE_PATH`.
3. Ingest review checklists directly from `$WORKTREE_PATH/.claude/reviews/<slug>-<angle>.md` (files with `NO_<ANGLE>_ISSUES` passed cleanly).

### 2. Tech Lead Triage

Merge findings into a unified, two-tier checklist:

```markdown
### Actionable Task Fixes (Scope for Claude Code worker):

- [ ] [SEVERITY: BLOCKER|WARNING|NIT] `<file:line>`
      Problem: <one-line description>
      Fix: <concrete goal/instruction raising code to project target standards>

### Product Decisions (Question for the User, excluded from the worker prompt):

- [ ] [DECISION] ... (format in `.claude/skills/_references/review-output.md`: Situation / Risk / Options A-B / Recommendation / Spec)

### Deferred Project Tech Debt (Out of Task Scope):

- [ ] [DEFERRED] `<file:line>`
      Problem: <systemic or pre-existing defect discovered in untouched/external code>
      Recommendation: <suggested follow-up ticket/refactoring>
```

**Triage Rules:**

- **Verify first**: follow Phase 3 steps 3-4 of `forked-agent-review` (open every BLOCKER/WARNING at `file:line`, follow the `Repro`, check against the spec) before building the checklist. Reviewers over-report.
- **Product Decisions** go to the user in the final report and stay out of the worker prompt.
- **Elevate Project Quality Bar**: Enforce modern project standards from `.claude/rules/` (Signals over legacy subjects, Signal Forms, strict types, `.equals()` for ObjectIDs).
- **Filter Out Sub-Standard Suggestions**: Discard band-aids (type suppression, `any`, ad-hoc workarounds, catching and swallowing errors) unless they guard a verified, reachable crash or data loss (then keep the finding and prefer the source fix), and discard low-value pedantic nits that do not meaningfully improve maintainability or correctness.
- **Scope Separation**:
  - _In-Scope_: Defects directly touched or introduced by this task. Handed to the worker for immediate remediation.
  - _Deferred Project Debt_: Systemic or pre-existing issues in untouched/shared files. Save to `$WORKTREE_PATH/.claude/reviews/deferred-<review-slug>.md` (the `deferred-` prefix keeps it out of the `<slug>-*.md` files that `prepare` and `cleanup` delete) and list every item in the final report to the user, offering to file issues. The folder is gitignored, so the report is the durable copy.
- **Filter Out Noise**: Hallucinations (contradicting `AGENTS.md`) and direct contradictions between angles (resolve by opening the code and checking which claim holds; if both hold, or neither can be checked, list it under Product Decisions, never drop it). Never drop a `security` finding for being "too complex" or against simplicity.

### 3. Routine Fix Delegation to Claude Code

1. Create prompt `/tmp/agent-prompt-<slug>-review-fix.txt` (first invoke the `write-brief` skill with the Skill tool and follow it) containing **ONLY the Actionable Task Fixes** (never include Deferred Debt in the prompt to prevent worker scope creep).
2. Delegate to Claude Code in the **same implementation session**, with the same guards and `SCHEMA`/`JQ` as in `implementation` → "Step Delegation":
   ```bash
   (cd "$WORKTREE_PATH" && timeout 1800 claude -p "$(cat /tmp/agent-prompt-<slug>-review-fix.txt)" \
     --resume "$(cat /tmp/agent-session-<slug>)" \
     --output-format json --json-schema "$SCHEMA" --max-turns 60 --max-budget-usd 5 \
     --permission-mode auto --permission-prompts none </dev/null > /tmp/agent-output-<slug>-review-fix.json 2>/tmp/agent-output-<slug>-review-fix.err)
   ```
3. The worker resolves findings, verifies the changes, and creates a separate atomic git commit (e.g. `fix: address review feedback`).

---

## Fault Tolerance & Anti-Churn

- **Rate Limits**: If Claude reports an account limit during review, await quota reset or perform inline review (the worker is not used for review).
- **Maximum 2 review-fix iterations** between the orchestrator and the worker.
- If minor cosmetic findings remain after 2 cycles, escalate directly to the user.

## Cleanup & Verification

- `git diff --check` passes with no whitespace or merge artifacts.
- Review fix commit is present in `git log -2 --oneline`.
- Working tree is clean (`git status`).
- Temporary files `/tmp/agent-*-<slug>*` are removed.
