---
name: write
description: >
  Writes concise, high-signal prompts for an AI agent with no memory of this conversation. Use before drafting any prompt, brief, specification, description, or handoff that an AI agent will execute or review. Do not use for performing the task or review itself, or for answering the user directly.
allowed-tools: Read Glob Grep
---

# Write a Prompt for an AI Agent

The reader is an AI agent with no memory of this conversation: it knows only what you write and what it can read in the repository.

If the goal, scope, or acceptance criteria are unclear, ask at most 1–3 brief questions for real blockers before drafting; pick sensible defaults for minor details. Use read-only tools only for quick, targeted lookups (exact paths, commands, or symbols) instead of deep codebase exploration—leave full investigation to the executing agent. Output the ready-to-use prompt in a single fenced code block so it can be copied directly; note any brief assumptions after the block, not inside it.

## Core principles

- **Outcome-first (what and why, not how).** State the goal and the reason behind it; leave implementation choices open unless a decision is already settled or a mistake is costly (migrations, security, data loss).
- **Minimal, not underspecified.** Match length to complexity: a simple task needs 1–3 sentences with no headings; use 5–15 lines (or more) only when scope, context, or risk requires it. Too short fails too—missing intent, checks, or boundaries cause guesswork and wasted turns.
- **One focused task.** Keep unrelated goals out of the same prompt; split large or multi-stage work into separate prompts.
- **Easy to scan.** Put the key point first and avoid walls of text; add sections or short bullets only when the prompt has multiple distinct parts, not for a 1–3 sentence ask. Use plain, unambiguous wording: short sentences, active voice, and one term per concept (do not call the same thing "job", "task", and "run").

## What to include (only what applies)

1. **Intent and why**: the goal, problem, or expected result and why it matters (1–3 sentences). The reason lets the agent resolve edge cases and trade-offs without guessing.
2. **Checkable criteria**: observable outcomes the agent can verify itself (behavior, test case, command). Everything the agent is judged on must be visible in the prompt.
3. **Boundaries, decisions, and escalation**:
   - expected action mode when not obvious (e.g., implement and run tests, propose a plan without editing files, or read-only investigation);
   - what is out of scope, must not be touched, or specific patterns to avoid (name concrete patterns, not generic "don't make it generic" lists);
   - non-obvious decisions already settled (with the reason and rejected option if it matters);
   - when to stop and ask or report uncertainty instead of guessing (e.g. missing data, broken assumptions, destructive or external actions).
4. **Pointers and canonical examples**: pass real material (error text, doc path, reference file to imitate, screenshot/ID) instead of paraphrasing what the repo or diff already shows. When style or subtle behavior matters, one concrete example beats a paragraph of rules.
5. **Tools, context, and output shape** (when relevant): exact commands, tools, or authoritative sources (to avoid wrong-tool dead ends), non-discoverable environment facts (paths, running services/ports, editable scope), and the expected response or artifact format.

## What to leave out

- Pressure wording and thoroughness boosters ("be thorough", "double-check", "CRITICAL", ALL CAPS)—state the reason or an explicit check instead; modern models overreact with redundant tool calls.
- Manual reasoning scaffolds ("think hard", "think step-by-step", "use a scratchpad")—they collide with native extended thinking.
- Heavy role-play personas, contradicting rules, or verbose few-shot reasoning chains.
- Rules already in `CLAUDE.md` or project rules (the reader loads them; a pointer like "read `docs/x.md`" is enough).
- Step-by-step solutions, exhaustive file lists, or diff walkthroughs when the reader can inspect the repo.

## Before finalizing

- Could a fresh agent with only this prompt and the repo misread the intent, guess on ambiguity, or finish wrong without knowing it? Add the missing context, check, or stop condition.
- If removing a line wouldn't change what the agent does, cut it. Also cut or reconcile anything that repeats what the repo/diff already shows, contradicts another rule, or dictates *how* when *what* is enough.
