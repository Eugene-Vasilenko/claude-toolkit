---
paths:
  - "plugins/**/skills/**"
  - "plugins/**/agents/**"
---
# Writing skill and agent instructions

Applies to every SKILL.md, its bundled files, and agent prompts in `plugins/`.
`scripts/lint-skills.py` checks the hard limits; the rest needs judgment.

## Content
- Write only what the model lacks. For each line ask: would the agent get this wrong without it? If not, cut it. No explanations of basics (git, JSON, what a PR is).
- Encode real knowledge: exact commands, paths, thresholds, formats, failure modes. "Follow best practices" or "handle errors appropriately" changes nothing.
- Facts that defy the model's assumptions go in a short Gotchas section in SKILL.md (not in a side file). Add one when there are such facts, not by default; every correction the agent needed belongs there.
- Give the reason for a non-obvious rule in one clause. Reasons generalize to edge cases; bare ALWAYS/NEVER do not.
- Calm wording. No CAPS pressure ("CRITICAL: YOU MUST"), no "think hard" or "double-check twice": modern models overreact to them. Use MUST only for a rule the model was seen ignoring.
- No contradicting rules. If two can collide, say which wins.
- No dates or version-gated advice ("before v2.1 do X"). Describe the current way.
- One term per concept throughout.
- Write in the style of ASD-STE100 (Simplified Technical English): short sentences (steps up to 20 words), one action per sentence, imperative mood, active voice, words with one meaning ("remove", not "get rid of"). If brevity collides with the reason clause above, keep the reason.

## Runtime facts
- The agent's cwd is the user's project, not the skill. Address bundled files as `${CLAUDE_SKILL_DIR}/...` (this skill) or `${CLAUDE_PLUGIN_ROOT}/...` (shared in the plugin); a bare `references/x.md` does not resolve.
- Each Bash tool call is a fresh shell: variables, `cd` and functions do not survive to the next call. Either keep dependent commands in one call, or have the agent paste the literal values printed earlier. Never write a step that sets `X=...` and a later step that uses `$X`.

## Freedom
- Match strictness to fragility. Judgment tasks (review, design): goals, criteria, heuristics. Fragile or ordered steps (migrations, git history rewrites, destructive ops): exact commands, "do not change the command".
- Give one default, not a menu. Mention an alternative only as an escape hatch.
- Teach the procedure for a class of tasks, not the answer to one instance.
- Deterministic work (parsing, sorting, format checks) belongs in a bundled script, not in prose. Say whether to run a script or read it.

## Structure
- Numbered steps for workflows; a checklist for long ones.
- Show what done looks like: output format or template, plus one concrete example when style matters.
- End with a verification step (test, lint, validator, re-read against the spec) and "if it fails, fix and repeat". For a single-action skill the minimum is showing the resulting state (e.g. `git log -1`, the PR URL). For batch or destructive work: plan, validate the plan, then execute.
- Phrase task-wide rules as standing rules, not one-off steps: the body is injected once and may be trimmed after compaction.
- Rules that must hold every time belong in a hook or permission, not in prose.

## Progressive disclosure
- SKILL.md body under 500 lines. Move detail to `references/`, examples to `assets/`, logic to `scripts/`.
- Reference files one level deep from SKILL.md: a reference does not send the agent on to another reference. Shared references at plugin level (`${CLAUDE_PLUGIN_ROOT}/references/`) and pointers to a sibling skill count as one level.
- Say when to open each: "Read `${CLAUDE_SKILL_DIR}/references/errors.md` if the API returns non-200", not "see references/".
- A reference file over 100 lines starts with a table of contents.

## Description (frontmatter)
- What it does and when to use it, key use case first, third person. Concrete verbs, file types, trigger phrases users actually type.
- Add "Do not use for ..." when the skill could fire on neighbouring tasks.
- Max 1024 chars (this repo); `description` + `when_to_use` max 1536 (Claude Code listing).
- Side effects (commit, push, deploy, posting) get `disable-model-invocation: true`, unless the user explicitly asks for the action or another skill must invoke it via the Skill tool (that flag blocks it); then the description says when not to use it.

## Before finishing
1. Run `scripts/lint-skills.py` and `claude plugin validate .`.
2. Re-read the diff against this file, or ask a fresh-context agent to review it against this file.
3. For a new or substantially changed skill, try it in a fresh session on 2-3 realistic prompts, including one where it should not trigger.
