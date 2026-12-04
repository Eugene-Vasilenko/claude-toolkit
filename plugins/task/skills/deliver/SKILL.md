---
name: deliver
description: >
  End-to-end task delivery: designs a technical solution and settles critical decisions with the user,
  delegates implementation to an isolated coordinator, runs an automated review/fix loop (up to 5
  iterations), and hands off to /gh:pr for a draft PR. Use when delivering a complete task or issue from
  design to PR. Do not use for small edits or questions.
argument-hint: '[issue-number | url | task-description]'
allowed-tools: Read Glob Grep Bash Write Edit Agent Skill
disable-model-invocation: true
---

# Deliver Task End-to-End

Coordinate full-lifecycle delivery of a task inside the current dedicated worktree: Design -> Implement -> Review/Fix -> Draft PR.

Keep the main conversation context clean: handle user communication and phase gates here, while delegating implementation and the review/fix loop to isolated subagents.

## Preconditions & Artifact Layout

1. Dedicated worktree, feature branch & clean tree: Assume you are already inside the task's dedicated worktree. Do not create or manage worktrees.
   - Run `git branch --show-current`: if empty (detached `HEAD`) or on a default branch (`main`, `master`, etc.), stop and ask the user to switch to a feature branch first.
   - Run `"${CLAUDE_PLUGIN_ROOT}/scripts/clean-tree.sh"` (after step 2's `mkdir -p .claude/deliver`): if it fails, stop and relay its message to the user (worker changes must never mix with pre-existing work).
2. Persistent task artifacts (in `.claude/deliver/`, which must be gitignored as part of plugin setup — never edit `.gitignore` or `.git/info/exclude`):
   - Create the directory first: `mkdir -p .claude/deliver`.
   - `clean-tree.sh` (step 1) also verifies that `.claude/deliver/` is ignored and untracked; run it after this `mkdir`, and relay its message if it fails.
   - `.claude/deliver/solution.md` — single source of truth: problem, technical solution, base branch, acceptance criteria, and `## Decisions` (updated across all phases).
   - `.claude/deliver/out-of-scope.md` — pre-existing or unrelated issues discovered during work, saved for separate follow-up.
3. Ephemeral directory: run `"${CLAUDE_PLUGIN_ROOT}/scripts/tmp-dir.sh"` (creates a private per-worktree directory in `/tmp` and prints its path). Record the printed path as `<TMP_DIR>`. Pass it to Phase 2 and Phase 3 subagents as the literal path (they do not share your shell), and remove it (`rm -rf <TMP_DIR>`) when the workflow finishes or aborts.

Standing rule: each Bash call is a fresh shell, so shell variables never carry over. `<NAME>` in a command stands for a literal value recorded from earlier output; paste it in.

---

## Phase 1: Technical Solution & Alignment

Invoke the `task:design` skill (via `Skill` tool) with the user's input (issue number, URL, or task description).

- Ensure `.claude/deliver/solution.md` is written with no remaining `TBD` entries under `## Decisions`.
- Hard gate: Wait for explicit user approval of the technical solution before starting Phase 2.

---

## Phase 2: Isolated Implementation

Spawn an isolated subagent via the `Agent` tool (passing the literal `<TMP_DIR>` path and the path `.claude/deliver/solution.md`).

Instruct the subagent to:
1. Invoke the `task:implement` skill using the `Skill` tool (do not just read the file).
2. Follow `task:implement` to partition `.claude/deliver/solution.md` into outcome-first work units, execute them via headless `claude -p` workers, and append any non-obvious autonomous implementation decisions to `## Decisions` in `.claude/deliver/solution.md`.
3. Return a concise report: `status` (`done` | `escalate` | `blocked`), `commits`, `checks`, `decisions_added`, `total_cost_usd`, `escalation_items` (if `escalate`), `stash_name` (if `escalate` and partial work was parked), and `blockers` (if `blocked`).

Phase 2 gate:
- `status == "done"`: proceed to Phase 3.
- `status == "escalate"`: present `escalation_items` to the user, append their answers to `## Decisions` in `.claude/deliver/solution.md`, and resume Phase 2 by spawning a new subagent with `<TMP_DIR>` and, if the report has a `stash_name`, that literal `stash_name` (the resumed `task:implement` restores the parked work; it inspects `git log` to skip already-committed units and continue with remaining work).
- `status == "blocked"`: clean up `<TMP_DIR>`, report `blockers` to the user (the worker's changes are left in place, nothing is rolled back), and stop.

---

## Phase 3: Automated Review & Fix Loop (Up to 5 Iterations)

Spawn an isolated subagent via the `Agent` tool (passing the literal `<TMP_DIR>` path, `start_iteration=1`, and `base_branch` from `.claude/deliver/solution.md` if recorded).

Instruct the subagent to:
1. Invoke the `task:review-fix` skill using the `Skill` tool (do not just read the file).
2. Follow `task:review-fix` starting at `start_iteration` (up to iteration 5) against `.claude/deliver/solution.md` as `--spec`, recording autonomous decisions and rejected false positives in `## Decisions` of `.claude/deliver/solution.md` and out-of-scope issues in `.claude/deliver/out-of-scope.md`.
3. Return a concise report: `status` (`clean` | `max_iterations` | `escalate` | `error`), `iterations_completed`, `next_iteration`, `commits`, `remaining_findings`, `escalation_items` (if `escalate`), `affected_angles` (if `escalate`), `error_details` (if `error`), `decisions_added`, `out_of_scope_count`, and `total_cost_usd`.

Phase 3 gate:
- `status == "clean"`: proceed to Phase 4.
- `status == "escalate"`: present all `escalation_items` to the user, append their answers to `## Decisions` in `.claude/deliver/solution.md`, and resume Phase 3 by spawning a new subagent with `<TMP_DIR>`, `start_iteration=<next_iteration>`, `resume_report=true`, `settled_escalations=<user answers>`, `affected_angles=<affected_angles>` (if returned), and `base_branch` (preserving the 5-iteration cap without re-running review on unchanged `HEAD`).
- `status == "error"`: unconditionally stop before PR creation. Clean up `<TMP_DIR>`, report `error_details` to the user, and stop.
- `status == "max_iterations"`: do not create a PR. Clean up `<TMP_DIR>`, present the `remaining_findings` along with paths to `.claude/deliver/solution.md` and `.claude/deliver/out-of-scope.md`, and ask the user whether to run another Phase 3 (a new run with `start_iteration=1`, so a fresh 5-iteration cap), fix manually, or open a draft PR anyway.

---

## Phase 4: Final Report & PR Handoff

1. Read `## Decisions` from `.claude/deliver/solution.md` and check `.claude/deliver/out-of-scope.md` (if present).
2. Clean up ephemeral temp files: `rm -rf <TMP_DIR>`.
3. Deliver a concise final report to the user:
   - Summary of what was built and how many review/fix iterations ran
   - Key autonomous decisions taken (the ones worth surfacing in the PR's `## Decisions` section, omitting trivial entries) + path to `.claude/deliver/solution.md`
   - Summary/count of out-of-scope issues discovered + path to `.claude/deliver/out-of-scope.md` (if any)
4. Prompt the user to run `/gh:pr` (passing `base_branch` from `.claude/deliver/solution.md` if non-default, e.g. `/gh:pr <base_branch>`) to create the draft PR. Because `gh:pr` is user-invoked only (`disable-model-invocation: true`), do not invoke it automatically; the key decisions surfaced above in the conversation (and in `.claude/deliver/solution.md`) are ready for `/gh:pr` to include in the PR's `## Decisions` section.
