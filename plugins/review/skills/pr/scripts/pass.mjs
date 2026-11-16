// One headless review pass (a fork of the baseline, or a cold start), and the prompts that start it.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { denialsNote, fmtCoverage } from './backends/common.mjs';
import { getBackend } from './backends/index.mjs';
import { readDiffIndex } from './git.mjs';
import { PLUGIN_ROOT, TURNS, log, runPaths, save } from './run.mjs';

// A pass that hits --max-turns returns no report. Its own session still holds everything it read,
// so one short extra pass turns that work into a (partial) report instead of losing it.
const WRAP_UP =
  'Turn limit reached. Call no more tools. Write your final report now, in the required output format, ' +
  'from what you have already read. Do not emit a clean-result token (NO_*_ISSUES) on a partial pass; ' +
  'add a line "Not reviewed:" naming the files or areas you did not get to.';

// Set once a pass reports the account limit: nothing more is started, the run stops and can be resumed.
let limitMsg = '';
export const limitHit = () => limitMsg;
const LIMIT_RE = /hit your .*limit|usage limit|rate.?limit/i;

/** Remembers the limit message (also in state.json, for `resume`). Call it with the text of an error result only. */
export function noteLimit(s, text) {
  if (!limitMsg && LIMIT_RE.test(text)) {
    limitMsg = text.trim().split('\n')[0].slice(0, 200);
    s.limit = limitMsg;
    save(s);
  }
}

// Slash-command arguments split on spaces: quote a path that has any (Windows user names).
export const pathArg = (name, p) => (/\s/.test(p) ? `${name}="${p}"` : `${name}=${p}`);
/** `spec=<path>` when the run has a spec, else false (so it drops out of `stagePrompt`). */
export const specArg = (s) => s.hasSpec && pathArg('spec', runPaths(s.slug).spec);

const contract = readFileSync(join(PLUGIN_ROOT, 'references', 'review-output.md'), 'utf8');

/**
 * The prompt of a review stage: `prompts/<stage>.md`, the output contract, and the arguments (`base=... scope=... <extra>`).
 * Everything the pass needs is in the prompt, so no plugin has to be loaded in the child and no Read is spent on the contract.
 */
export const stagePrompt = (s, stage, ...args) =>
  [
    readFileSync(join(PLUGIN_ROOT, 'skills', 'pr', 'prompts', `${stage}.md`), 'utf8'),
    contract,
    `# Arguments\n\n${[`base=${s.base}`, `scope=${s.scope}`, ...args.filter(Boolean)].join('\n')}`,
  ].join('\n\n---\n\n');

/** `part=<i>/<n>` for part `i` (0-based) of a split PR, else false (so it drops out of `stagePrompt`). */
export const partArg = (s, i) => s.shards.length > 1 && `part=${i + 1}/${s.shards.length}`;

/** One headless backend run. `mode` is `'cold'`, `'fork'`, or `'resume'`. `maxTurns` is derived from `TURNS[stage]`. */
export function runBackend(s, promptText, { mode = 'cold', sessionId, stage = 'angle', onLine }) {
  if (!(stage in TURNS)) {
    throw new Error(`unknown review stage "${stage}"`);
  }
  return getBackend(s).run({
    prompt: promptText,
    cwd: s.worktree,
    slugDir: runPaths(s.slug).dir,
    mode,
    sessionId,
    stage,
    maxTurns: TURNS[stage],
    onLine,
  });
}

/** What a pass looked at (see `parseCoverage`), as the data and as one line. */
export function passCoverage(s, stdout, denied, inherited = [], part = 0) {
  const p = runPaths(s.slug);
  // part null: a pass over the whole PR, which has no diff file of its own (no N/M figure).
  const index = part === null ? [] : readDiffIndex(p.files(part));
  const c = getBackend(s).parseCoverage(stdout, {
    file: part === null ? undefined : p.diff(part),
    index,
    repo: s.worktree,
  });
  return { data: c, text: fmtCoverage(c, denied, index.length, inherited) };
}

/** Mirrors a pass's assistant text and tool calls into progress.log. */
function progress(s, name, line) {
  for (const entry of getBackend(s).parseProgress(line)) {
    log(s.slug, `[${name}] ${entry}`);
  }
}

/**
 * Runs one pass and saves its final message to `out`.
 * Returns the status (done|partial|error), the cost of this pass alone and a one-line coverage summary.
 */
export async function runPass(s, name, promptText, { cold = false, stage = 'angle', out, part = 0, whole = false }) {
  if (limitHit()) {
    return { status: 'skipped', cost: 0, coverage: `not started: ${limitHit()}`, reason: '' };
  }
  if (!(stage in TURNS)) {
    throw new Error(`unknown review stage "${stage}"`);
  }
  const maxTurns = TURNS[stage];
  rmSync(out, { force: true });
  rmSync(`${out}.partial`, { force: true });
  const backend = getBackend(s);
  const base = s.shards[part];
  const res = await runBackend(s, promptText, {
    mode: cold ? 'cold' : 'fork',
    sessionId: cold ? undefined : base.session,
    stage,
    onLine: (line) => progress(s, name, line),
  });
  const result = backend.parseResult(res.stdout, { maxTurns });
  let stdout = res.stdout;
  let stderr = res.stderr;
  let status = res.code === 0 ? 'done' : 'error';
  let cost = result.cost;
  let denials = result.denials;
  let wrapError = '';

  if (res.code === 0 && result.ok && result.text.trim()) {
    writeFileSync(out, result.text);
  } else if (result.subtype === 'error_max_turns' && result.session) {
    log(s.slug, `[${name}] turn limit reached, asking for a partial report`);
    const wrap = await runBackend(s, WRAP_UP, {
      mode: 'resume',
      sessionId: result.session,
      stage: 'wrapUp',
    });
    stdout += wrap.stdout;
    stderr += wrap.stderr;
    const w = backend.parseResult(wrap.stdout, { maxTurns: TURNS.wrapUp });
    denials = [...denials, ...w.denials];
    cost = backend.costIncludesBase ? w.cost || cost : cost + w.cost;
    if (wrap.code === 0 && w.ok && w.text.trim()) {
      writeFileSync(out, w.text);
      status = 'partial';
      writeFileSync(`${out}.partial`, ''); // a resumed run must not show this report as complete
    } else {
      wrapError = w.isError && w.text.trim() ? w.text : `turn limit (${maxTurns}) reached and wrap-up failed`;
    }
  }

  // An error result with exit code 0 (a rate limit) still leaves no report.
  if (status === 'done' && !existsSync(out)) {
    status = 'error';
  }
  const p = runPaths(s.slug);
  writeFileSync(p.file(`${name}.jsonl`), stdout);
  // Why it failed (a limit, an API error, or a failed wrap-up): surface it in the summary and .err log.
  const errorText = result.isError ? result.text : wrapError;
  const reason = errorText ? errorText.trim().split('\n')[0].slice(0, 200) : '';
  if (reason) {
    noteLimit(s, reason);
  }
  writeFileSync(p.file(`${name}.err`), stderr + denialsNote(denials) + (reason ? `\n[error] ${errorText}\n` : ''));
  return {
    reason,
    status,
    turns: result.turns,
    cache: result.cache,
    // Some CLIs (Claude Code) report the whole conversation total on forks, baseline included: subtract it.
    cost: cold || !backend.costIncludesBase || cost < base.cost ? cost : cost - base.cost,
    coverage: passCoverage(s, res.stdout, denials.length, cold ? [] : base.covered, whole ? null : part).text,
  };
}

