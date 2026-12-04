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
| [`task`](#task) | `/task:deliver`, `/task:design`, `/task:implement`, `/task:review-fix` | End-to-end task delivery: technical design, isolated worker implementation, multi-angle review-fix loop, and draft PR |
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

- `/task:deliver` — End-to-end task delivery: design technical solution with the user, delegate implementation to an isolated coordinator, run up to 5 review-fix iterations recording decisions and out-of-scope issues, and hand off to `/gh:pr` for draft PR creation.
- `/task:design` — Analyze a ticket or request, write a technical solution specification (including settled decisions) in `.claude/deliver/solution.md`, and resolve critical decisions with the user.
- `/task:implement` — Isolated Implementation Coordinator: partition `.claude/deliver/solution.md` into outcome-first briefs (`brief:write`) and dispatch headless `claude -p` worker sessions.
- `/task:review-fix` — Automated multi-angle review and fix loop (up to 5 iterations) using the `review` plugin in `--local` mode, recording autonomous decisions in `.claude/deliver/solution.md` and out-of-scope issues in `.claude/deliver/out-of-scope.md`.

Setup & companion plugins for `/task:deliver`:
- Add `.claude/deliver/` to your repository's `.gitignore` (or global gitignore) so task artifacts (`solution.md`, `out-of-scope.md`) stay untracked.
- Install companion plugins from this marketplace: `review@claude-toolkit` (required by `review-fix`), `gh@claude-toolkit` (recommended for draft PR creation via `/gh:pr`), and `brief@claude-toolkit` (recommended for worker briefs).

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

Check before pushing: `claude plugin validate .`.

## License

MIT
