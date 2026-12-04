---
name: design
description: >
  Analyzes a task or GitHub issue, explores the codebase, writes a technical solution specification
  (including decisions) to .claude/deliver/solution.md, explains the problem and solution to the user, and
  resolves only critical decisions before approval. Use as the design stage of the task:deliver workflow or
  when asked to design a task solution for delivery. Do not use for general design questions, brainstorming
  or code explanations: it writes files.
allowed-tools: Read Glob Grep Bash Write Edit Agent
---

# Task Design (Technical Solution Spec)

Analyze a task, produce an outcome-first technical solution document in `.claude/deliver/solution.md` (including settled decisions), and align with the user on the problem, solution, and any critical decisions.

## Invariants

- Technical solution, not a step-by-step script: Describe *what* the solution is, *why*, invariants, contracts, and checkable acceptance criteria. Do not micromanage into coding steps — `task:implement` will partition the solution into execution units.
- Single source of truth: `.claude/deliver/solution.md` holds both the technical solution and `## Decisions` (later phases append autonomous decisions to the same section).
- No implementation edits: Do not modify source code during design.
- No worktree or gitignore management: Operate in the current worktree; never edit `.gitignore` or `.git/info/exclude`.
- Only critical decisions: Never bother the user with trivial naming, local helper structure, or standard convention choices. Escalate only decisions that meaningfully affect behavior, architecture, public contracts, data integrity, or scope.

---

## Procedure

### 1. Ingest Requirements

- Existing spec: If `.claude/deliver/solution.md` already exists, read it and ask the user whether to refine it or start fresh. If starting fresh, remove any stale `.claude/deliver/out-of-scope.md` as well.
- GitHub issue / URL: Fetch full details with `gh issue view <ref> --json number,title,body,labels,comments`.
- Free-text request: Extract the core problem, desired outcome, and constraints from the user's message and recent git history (`git log -n 5 --oneline`).
- Only record a `Base branch` (as a bare branch name without `origin/`, e.g. `feat/parent`) if the user explicitly specifies one or the branch is stacked on another feature branch; otherwise omit it so later review and PR phases auto-detect the nearest parent branch.
- Ensure `.claude/deliver` exists (`mkdir -p .claude/deliver`).

### 2. Codebase Analysis

- Read the repository's `CLAUDE.md` / `AGENTS.md` and relevant project docs or rules first.
- For broad exploration across multiple directories or layers, use read-only `Explore` subagents to keep the main conversation context clean.
- Verify:
  - Where the problem actually lives (root cause, not just symptoms).
  - Existing patterns, abstractions, contracts, and conventions to follow.
  - Behavioral symmetry with adjacent features, edge cases, permissions/auth, error handling, and lifecycle cleanup.
  - Exact repo validation commands (build, lint, typecheck, test).

### 3. Identify Critical Decisions

Separate findings into:
- Critical decisions (require user input): ambiguous requirements, architectural trade-offs with lasting consequences, breaking API/schema changes, security/data trade-offs, or scope boundaries with multiple reasonable interpretations.
- Non-critical details (leave to the implementing agent): internal function decomposition, local variable names, minor refactoring choices already governed by repo conventions.

### 4. Draft `.claude/deliver/solution.md`

Write `.claude/deliver/solution.md` using this structure:

```markdown
# <Short Task Title>

- **Reference**: <GitHub issue #N / URL or "User request">
- **Base branch**: <optional; bare branch name without `origin/`, e.g. `feat/parent` — omit to auto-detect>

## Problem & Goal
<Plain-language description of the problem, root cause if known, and desired outcome.>

## Scope
- **In scope**: <concrete deliverables>
- **Out of scope**: <explicit boundaries to prevent scope creep>

## Technical Solution
<Concise description of the target design: data flow, contracts/APIs, state/lifecycle behavior, and key components involved. Focus on what must be built and how pieces fit together, without dictating line-by-line code.>

## Architecture & Invariants
- <Only non-obvious constraints, target patterns, contracts, or risks the implementing agent cannot easily infer>
- <Key areas/modules as navigational hints — no line numbers or step-by-step code walkthroughs>

## Decisions
- <Critical decisions settled with the user, or marked TBD pending user input>

## Acceptance Criteria & Verification
- <Checkable behavioral criteria>
- <Exact repo validation commands to run (build, lint, test)>
```

### 5. Present to User & Refine

Present a concise, easy-to-read message to the user:
1. The problem: What is happening and why (plain language, no jargon dump).
2. The technical solution: High-level summary of the proposed design and scope (referencing `.claude/deliver/solution.md`).
3. Critical decisions (only if any exist): For each decision, state the trade-off, 2–3 concrete options, and your recommendation.

Wait for the user's response:
- Update `.claude/deliver/solution.md` with the user's answers and adjustments (replacing every `TBD` under `## Decisions` with the settled choice and rationale).
- Before finishing, verify that zero `TBD` entries remain under `## Decisions` and that the user has explicitly approved the solution.
