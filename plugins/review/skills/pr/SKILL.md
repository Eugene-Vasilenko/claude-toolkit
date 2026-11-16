---
name: pr
description: >
  Deep multi-angle code review of the current branch or PR: one warm baseline session, several parallel focused
  passes (architecture, correctness, security, reuse, hygiene, simplicity, root cause), findings verified and merged
  into one checklist. Runs several headless sessions (Claude Code or OpenCode V2), so it costs noticeably more than a
  normal review. Run it explicitly with `/review:pr`.
allowed-tools: Read Glob Grep Bash(node ${CLAUDE_SKILL_DIR}/scripts/forked-review.mjs *) Bash(node "${CLAUDE_SKILL_DIR}/scripts/forked-review.mjs" *)
disable-model-invocation: true
---

# Forked Agent Review

Perform multi-angle, deep code reviews using session forking and prompt caching in Claude Code or OpenCode V2.

## Quick start

- Run `/review:pr` on the branch you want reviewed. A run that stopped (account limit, crash) is continued with `/review:pr resume`. Optional: name the angles ("security and correctness only"), the base branch, or `working-tree` to include uncommitted changes.
- Result: one checklist ordered BLOCKER > WARNING > NIT, plus questions for the author and deferred tech debt. Nothing is written into the repo; temp files live in `<tmpdir>/review-<slug>/` and are kept after the run.
- Cost: a baseline session (one per part for a big PR), an analyze fork, parallel angle sessions and a consolidation fork. The runner prints an estimated cost (client-side, not the bill). For a trivial change ask for one or two angles.
- Needs: `git`, Node.js 18+, and either the `claude` CLI (on Windows the native `claude.exe`) or `opencode` V2 (`2.0+`). `gh` (authenticated) is optional: with it the base branch and the spec (PR text and linked issue) come from the PR; without it pass `--base <branch>` and there is no spec.

## How it works

You are only the orchestrator: you never read the diff and never see the angle reports. Everything runs in forks of one warm baseline session:

```
you ─ prepare ─► baseline (reads the diff, warms the cache)
you ─ analyze ─► fork: analyze  picks the angles
                   └─ names the angles; the runner then runs:
                      fork per angle, in parallel ─► reports in the temp dir
                      └► fork: consolidate  verifies and merges ─► final report
you ◄────────── the final report
```

A big PR is split into parts: one baseline per part, every angle runs on every part (at most 10 processes at once, env `REVIEW_CONCURRENCY`) except `rootcause` and `simplicity`, which run once on the whole PR; each part's findings are verified in a fork of its own baseline, and a final consolidation merges the parts and checks the contracts that cross parts.

The reviewed repository's own hooks, MCP servers and settings never run in these sessions (Claude Code: `--setting-sources user --strict-mcp-config`; OpenCode: isolated ephemeral server with `OPENCODE_DISABLE_PROJECT_CONFIG=1` and read-only policies); the baseline reads `CLAUDE.md` and `AGENTS.md` explicitly.

Open `${CLAUDE_SKILL_DIR}/scripts/forked-review.mjs` only when a permission or turn-limit error needs explaining; the reasons are in its comments.

## Workflow

`RUN` below stands for `node ${CLAUDE_SKILL_DIR}/scripts/forked-review.mjs` (if `${CLAUDE_SKILL_DIR}` was not expanded by your harness, replace it with this skill's base directory). Write the whole command out in every Bash call: no shell variable for the path (`RUN=...; node $RUN`), no chaining or pipes (`;`, `&&`, `|`), and quote the path only if it has spaces. The skill pre-approves exactly that form, so any other Bash command asks the user. Run it from the repository (or worktree) root and never `cd` elsewhere. The runner keeps everything in `<tmpdir>/review-<slug>/state.json`, so after `prepare` every command needs only the slug.

### Resume

The user asks to resume or continue a stopped review, or runs `/review:pr resume`: do not run `prepare`. Run `RUN resume` with `run_in_background` (if unavailable, run synchronously with a 2400000 ms timeout); it finds the newest unfinished run of this worktree itself (`RUN resume $SLUG` names one). It redoes only what is missing: the baseline parts without a session, then every pass without a report. Then continue at Phase 3. It fails with `HEAD moved since prepare` if the code changed since `prepare`: tell the user to start over. If the account limit is still active it stops at once and says so: tell the user when it resets (the message names the time).

### Phase 0: Resolve inputs

`RUN prepare [--base <branch>] [--scope committed|working-tree|both] [--angles a,b] [--hint "<text>"] [--spec <path>] [--local] [--backend claude|opencode|auto]`. Scope default `committed` ("ignore local changes" = committed). Backend defaults to `auto` (detects host CLI, or override via `--backend` / `REVIEW_BACKEND`; saved in `state.json` for all later phases). Pass `--spec <path>` to supply a local requirements/solution file (and `--local` to review local branch commits against base without matching a remote PR head). Pass the user's wishes about angles like this:

- An exact set ("only security and correctness"): `--angles security,correctness`. No analyze fork runs then.
- Any other wish ("also security", "skip simplicity", "this is risky auth code"): `--hint "<the user's words>"`. Do not interpret it, the analyze fork knows the diff. When unsure whether it is an exact set, use `--hint`.
- Nothing said: pass neither.

`prepare` resolves the PR (slug `pr<number>-<random>`, base branch) and builds the spec file (PR text plus the linked issue). Without a PR the slug is the branch name plus a random suffix and the base is the nearest parent branch; on a tie it fails: pass `--base`. With a PR, run it without `--base`. With a PR it fails if the local file count differs from the PR (fetch, pull or push, then repeat). It also writes the diff (heaviest files first) and a file table into the temp directory for the baseline. A diff over ~150 KB is split into parts of whole files (`parts=N`, at most 4, env `REVIEW_MAX_SHARDS`; if the diff needs bigger parts than a baseline reads in full, `prepare` warns on stderr): each part gets its own baseline, so the cost grows roughly N times. It prints `slug=... backend=... base=... scope=... spec=yes|no parts=N angles=...`; use the slug as `$SLUG`. `spec=no`: say so in the report.

### Phase 1: Baseline warm-up

`RUN baseline $SLUG` (Bash `timeout` 400000 ms). Failure prints the path of the `.err` log: read it. An account limit is not a reason to give up: the message ends with how to continue (`RUN resume`); it redoes only the parts that failed.

### Phase 2: Analyze, angles, consolidation

`RUN analyze $SLUG` with `run_in_background` (if unavailable, run synchronously with a 2400000 ms timeout); it runs for minutes. Wait for it, do not poll. The run directory `<tmpdir>/review-$SLUG/` is kept after printing the report. Progress is in `<tmpdir>/review-$SLUG/progress.log`, read it only if the user asks.

Success:
- stdout: the `Angles:` and `WHY:` lines, then the final report.
- stderr: the cost summary. Per pass it shows `turns` and `cache` (share of input served from the prompt cache; a low value on a fork means the baseline's cache was lost).
- Coverage per pass: `diff N/M files` (changed files whose diff it read; for a fork, including what the baseline read), `other files read`, greps, `truncated` (a tool result cut to a preview), `denied` (refused commands).

Failure (exit 1) prints the paths of the logs: read them.
- The run can be resumed. Tell the user the reason (the error text is in the output) and, for a limit, when it resets. `RUN resume` reuses the chosen angles and every report already saved (a partial one too) and runs only the rest (`reused` in the cost summary).
- A failed angle does not fail the run: the report lists it as failed.
- A partial angle (turn limit) is named in the report; to review it deeper, run again with a higher `REVIEW_MAX_TURNS`.

### Phase 3: Report

Give the user the final report as it is, with the `Angles:` line and the cost summary (including the coverage figures) on top. Do not re-verify or reshape it.

For questions afterwards, answer from the report; for more depth read the code, or the baseline transcript (its session id is in `<tmpdir>/review-$SLUG/state.json`).
