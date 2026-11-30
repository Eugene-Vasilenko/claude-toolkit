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
| [`git`](#git) | `/git:commit`, `/git:fixup`, `/git:reorganize`, `/git:rebase-on-parent` | Local git workflow: commits, fixups, history reorganization, rebasing on parent |
| [`gh`](#gh) | `/gh:pr`, `/gh:issue` | GitHub workflow via `gh` CLI: creating and updating pull requests and issues |
| [`task`](#task) | `/task:orchestrate`, `/task:task-planning`, `/task:plan-review`, `/task:implementation`, `/task:review-fix`, `/task:quality-review` | Task planning, plan review, implementation, review-fix loop and quality review |
| [`brief`](#brief) | `/brief:write` | Write concise, high-signal, outcome-first prompts for an AI agent |

### review

```
/plugin install review@claude-toolkit
/review:pr
```

- Reviews the current branch against its base using one warm baseline session, an analyze fork that picks the angles, parallel angle passes, and a consolidation fork that verifies and merges findings.
- Angles: architecture, correctness, security, reuse, hygiene, simplicity, root cause. Pass custom wishes (`/review:pr also check security`), a base branch, or `working-tree` for uncommitted changes. Resume a stopped run with `/review:pr resume`.
- Output: one checklist (`BLOCKER` > `WARNING` > `NIT`), questions for the author, and deferred tech debt. Main session stays small; nothing is written into your repo.
- Safety & cost: reviewers only get Read, Glob and Grep (no shell), reads are confined to the repo and run directory, and the repo's own hooks/MCP servers never run. Runs multiple headless sessions, so it costs more than a normal review (the runner prints an estimate per step).
- Needs: `git`, Node.js, and `claude` 2.1.257+ or `opencode` 2.0+ (auto-detected; override with `--backend claude|opencode`). `gh` is optional (supplies base branch and PR/issue spec). Marked `disable-model-invocation`.
- OpenCode V2 / Agent Skills symlink: `ln -s /path/to/claude-toolkit/plugins/review/skills/pr ~/.agents/skills/review-pr` (invoke as `@review-pr`).

### git

```
/plugin install git@claude-toolkit
```

- `/git:commit` — Stage relevant changes and create Conventional Commits (splits different types into separate commits).
- `/git:fixup` — Fold uncommitted fixes into the existing branch commits they belong to instead of adding fix commits.
- `/git:reorganize` — Rewrite a messy committed branch history into a clean, logical series while keeping the final code identical.
- `/git:rebase-on-parent` — Rebase the current branch onto the latest tip of its parent branch (handles rebased parents and intent-aware conflict resolution).

None of the `git` skills ever push.

### gh

```
/plugin install gh@claude-toolkit
```

- `/gh:pr` — Create or update a GitHub PR via `gh` with base-branch detection (including stacked PRs), title/body formatting, and issue linking.
- `/gh:issue` — Create or update a GitHub issue via `gh` with duplicate check, outcome-first structure, and label validation.

Needs `gh` CLI. Never pushes. Optional companion: `brief@claude-toolkit` (`/gh:pr` and `/gh:issue` invoke `brief:write` when installed so PRs and issues are written for AI agents as well as humans).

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

- Writes concise, high-signal, outcome-first prompts for an AI agent with no memory of the current conversation: intent and why, checkable criteria, boundaries and escalation rules, real pointers/examples, and tool or output context.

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
