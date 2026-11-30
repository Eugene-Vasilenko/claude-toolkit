---
name: write-brief
description: >
  Write a brief for another agent or reader. Use BEFORE creating a GitHub issue, running `claude -p`, or spawning a subagent, and when asked for a prompt, task, issue, review request or test request.
allowed-tools: Read Glob Grep Bash
---

# Write a Brief

A brief tells another agent (or a future one reading an issue) what to achieve. It has no memory of this conversation: it knows only the brief and what it can read in the repo.

## Default: short, outcome-first, agent keeps freedom

State the result and how to check it. Leave the implementation to the agent. Add detail only when the user asks for it, or a mistake is expensive (migrations, security, data loss). Typical size: 5-15 lines. Too short also fails: the agent misreads the goal or repeats work. Short on "how", complete on "what, why, done when, limits".

## Skeleton

1. **Goal and why**: the result and the reason, 1-3 sentences. The reason lets the agent decide details itself.
2. **Done when**: a checkable criterion (command, test, observable behavior). Everything it is judged on must be visible in the brief.
3. **Boundaries**: only what the agent cannot discover itself: decisions already taken, out of scope, risky areas. Name concrete things to avoid, not generic "Do not" lists.
4. **Pointers**: doc page, reference file to imitate, issue/plan number. Pass real material (error text, screenshot or file path) instead of describing it. No lists of files or line numbers.
5. **Freedom and report**: "implementation choices are yours; return doubts and decisions in your final answer", plus the output format the caller needs (the `summary` field when a JSON schema is used).
6. **Environment** (when the agent works elsewhere or touches a running system): worktree path, what is running (ports), what may be changed, where the report goes.

Never include: "be thorough", "double-check", "think hard", "CRITICAL" or ALL CAPS (state the reason instead), role-play, rules that contradict each other, or text copied from CLAUDE.md/rules (the agent loads them; a pointer like "read `docs/x.md` first" is fine).

## Variants

- **Execute**: the skeleton. Commit message: ask for a Conventional Commit, do not dictate the text.
- **Plan**: skeleton plus "return a plan and open questions, change no code".
- **Review**: if the project has its own review skill or command, use it instead of an ad-hoc prompt. Otherwise give the diff/plan/spec reference and what counts as a gap. Do not pass the author's reasoning. Say what to skip (e.g. style): a reviewer asked to find problems always finds something. Review committed work, say if working-tree changes count. The spec and issue text are claims that may be outdated; decisions made during the work may be missing from them. Read-only tools. Output: findings with severity.
- **Test**: say what to test and the risk areas, not every case; give the environment (item 6) and a verdict format (PASS / FAIL / BLOCKED). The agent picks cases, runs the app, reports evidence (commands, output, screenshots).
- **GitHub issue**: `Problem` (symptom, where, cause if known) / `Expected` / `Acceptance`, optional `Out of scope` (useful for sub-issues). Leave design choices open ("how to detect X is decided in the fix"). Link parent/related issues. An issue is a future prompt: no step-by-step solution.

## Before sending

- Could the agent finish and be wrong without knowing it? Add a check to "Done when".
- Does any line dictate how, not what? Remove it unless the user asked.
- Goal still unclear or the task is big? Do not write the brief yet: clarify with the user, write a short spec, and brief from it. Split long work into sessions; one brief per session.
