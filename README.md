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
