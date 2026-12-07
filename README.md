# claude-toolkit

Claude Code marketplace: skills, agents, hooks and other tools. Each plugin is independent, install only what you need.

## Install

```
/plugin marketplace add Eugene-Vasilenko/claude-toolkit
/plugin install <plugin>@claude-toolkit
```

Example: `/plugin install review@claude-toolkit`.

No GitHub SSH key? Set `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`.

## Plugins

| Plugin | Skills | What it does |
|---|---|---|
| [`review`](#review) | `/review:pr` | Multi-angle code review of a branch or PR using forked sessions and prompt caching |
| [`git`](#git) | `/git:commit`, `/git:tidy-branch`, `/git:rebase-on-parent`, `/git:pr` | Git workflow: commits, history cleanup, rebasing on parent, creating/updating PRs |
| [`task`](#task) | `/task:orchestrate`, `/task:task-planning`, `/task:plan-review`, `/task:implementation`, `/task:review-fix`, `/task:quality-review` | Task planning, plan review, implementation, review-fix loop and quality review |
| [`brief`](#brief) | `/brief:write` | Write a short outcome-first brief for another agent, `claude -p` run, or GitHub issue |

### review

```
/plugin install review@claude-toolkit
/review:pr
```

- Reviews the current branch against its base. Optional: name the angles ("security and correctness only"), a base branch, or include uncommitted changes. Resume a stopped run with `/review:pr resume`.
- Angles: architecture, correctness, security, reuse, hygiene, simplicity, root cause. A fork that knows the diff picks the angles by the size and kind of the change, or follows your wishes (`/review:pr also check security`).
- Your main session stays small: it never reads the diff or the angle reports, it only receives the final report.
- Output: one checklist (BLOCKER > WARNING > NIT), questions for the author, deferred tech debt. Findings are re-checked against the code before they are reported. Nothing is written into your repo.
- Cost: one baseline session, an analyze fork, parallel sessions and a consolidation fork, so more than a normal review. The runner prints an estimated cost per step.
- Safety: reviewers get only Read, Glob and Grep (no shell), reads are confined to the repo and the run directory, and the reviewed repo's own hooks and MCP servers never run. Needs `claude` 2.1.257 or newer.
- Needs: `git`, Node.js, `claude` CLI. `gh` is optional: it supplies the base branch and the spec (PR text and linked issue). Without it, pass a base branch.
- Runs only when you call it: the skill is marked `disable-model-invocation`, so Claude never starts it by itself.

### git

```
/plugin install git@claude-toolkit
```

- `/git:commit` — Stage relevant changes and create Conventional Commits (splits different types into separate commits).
- `/git:tidy-branch` — Clean up branch commits in `fixup` (fold uncommitted fixes into existing commits) or `reorganize` (rewrite history into a clean series) mode.
- `/git:rebase-on-parent` — Rebase the current branch onto the latest tip of its parent branch (handles rebased parents and intent-aware conflict resolution).
- `/git:pr` — Create or update a GitHub PR via `gh` with base-branch detection (including stacked PRs), title/body formatting, and issue linking.

None of the `git` skills ever push.

### task

```
/plugin install task@claude-toolkit
```

- `/task:orchestrate` — Orchestrate full-lifecycle task delivery (planning, worktree creation, worker delegation, multi-angle review).
- `/task:task-planning` — Analyze a task and produce a structured implementation plan.
- `/task:plan-review` — Audit an implementation plan before coding starts.
- `/task:implementation` — Delegate planned steps to Claude Code worker sessions.
- `/task:review-fix` — Run multi-angle review and fix loop with a worker session.
- `/task:quality-review` — Run interactive code quality review and refactoring.

### brief

```
/plugin install brief@claude-toolkit
/brief:write
```

- Produces a short (5–15 lines), outcome-first brief for another agent, subagent, `claude -p` run, or GitHub issue: goal and why, checkable done criteria, boundaries, pointers, and expected report format.

## Layout

```
.claude-plugin/marketplace.json   # plugin catalog
plugins/<name>/
  .claude-plugin/plugin.json
  skills/<skill>/SKILL.md
```

Check before pushing: `claude plugin validate . --strict`.

## License

MIT
