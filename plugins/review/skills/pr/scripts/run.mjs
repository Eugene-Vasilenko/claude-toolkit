// Shared by every command: constants, the paths of one run, state.json, small helpers.
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------------------------

export const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export const ANGLES = ['architecture', 'correctness', 'hygiene', 'reuse', 'rootcause', 'security', 'simplicity'];
// Cold angles must form their verdict before seeing the diff, so they never fork the baseline session.
export const COLD = new Set(['rootcause', 'simplicity']);

export const SCOPES = ['committed', 'working-tree', 'both'];

// --max-turns per kind of pass. REVIEW_MAX_TURNS overrides angle passes, REVIEW_BASELINE_TURNS the baseline,
// REVIEW_CONSOLIDATE_TURNS consolidation; anything but a positive integer is ignored.
const envTurns = (name, dflt) => (/^[1-9]\d*$/.test(process.env[name] ?? '') ? Number(process.env[name]) : dflt);
export const TURNS = {
  baseline: envTurns('REVIEW_BASELINE_TURNS', 25),
  angle: envTurns('REVIEW_MAX_TURNS', 50),
  coldAngle: envTurns('REVIEW_MAX_TURNS', 45),
  analyze: 15,
  consolidate: envTurns('REVIEW_CONSOLIDATE_TURNS', 50),
  wrapUp: 3,
};

// ---------------------------------------------------------------------------------------------------------------
// Paths: everything of one run lives in <tmpdir>/review-<slug>/
// ---------------------------------------------------------------------------------------------------------------

// The real path: macOS tmpdir is behind the /var -> /private/var symlink, Windows may return an 8.3 short
// name; permission rules and `--add-dir` match real paths.
export const TMP = realpathSync.native(tmpdir());

// A slug becomes a directory name: no path separators, and it cannot start with a dot (never `.` or `..`).
export const SLUG_RE = /^\w[\w.-]*$/;

export function chmodQuiet(path, mode) {
  if (!existsSync(path)) return;
  try {
    chmodSync(path, mode);
  } catch {
    // Windows or unsupported FS
  }
}

/** Verifies `dir` is a private, non-symlink directory owned by the current user (creating it when `create: true`). */
export function ensurePrivateDir(dir, { create = false } = {}) {
  if (!existsSync(dir)) {
    if (!create) fail(`missing directory "${dir}"`);
    mkdirSync(dir, { mode: 0o700 });
    return;
  }
  const st = lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    fail(`unsafe directory "${dir}": expected a regular directory`);
  }
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) {
    fail(`unsafe directory "${dir}": not owned by current user`);
  }
  chmodQuiet(dir, 0o700);
}

/** All paths belonging to one run: `<tmpdir>/review-<slug>/` (review artifacts) and `<tmpdir>/review-rt-<slug>/` (private backend runtime). */
export function runPaths(slug) {
  if (!slug || !SLUG_RE.test(slug)) {
    fail(`bad slug "${slug}"`);
  }
  const dir = join(TMP, `review-${slug}`);
  const file = (name) => join(dir, name);
  return {
    dir,
    // Separate private control-plane directory outside `dir` for backend state/credentials (never exposed to reviewers).
    runtime: join(TMP, `review-rt-${slug}`),
    file,
    state: file('state.json'),
    spec: file('spec.md'),
    hint: file('hint.md'),
    // Part i of a big PR has its own diff and file table; a small PR is one part.
    diff: (i) => file(`diff-${i}.patch`),
    files: (i) => file(`files-${i}.tsv`),
    allFiles: file('files-all.tsv'),
    parts: file('parts.md'),
    commits: file('commits.txt'),
    report: (name) => file(`${name}.md`),
    partReports: (i) => file(`reports-${i}.md`),
    reports: file('reports.md'),
    final: file('final.md'),
    analyze: file('analyze.md'),
  };
}

// Parts of a big PR: each gets its own baseline; angle passes run per part, at most LIMIT processes at once.
// At least 1: a value like 0.5 or -1 would make planShards grow its limit forever.
export const MAX_PARTS = Math.max(1, Math.floor(Number(process.env.REVIEW_MAX_SHARDS) || 4));
export const LIMIT = envTurns('REVIEW_CONCURRENCY', 10);
// Cold angles whose question concerns the whole change (root cause, simplicity): one pass for the whole PR.
export const WHOLE = new Set(['rootcause', 'simplicity']);

/** Runs `fn` over `items`, at most `limit` at a time; results keep the order of `items`. */
export async function pool(items, limit, fn) {
  const out = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export const log = (slug, line) => appendFileSync(runPaths(slug).file('progress.log'), `${line}\n`);

export const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'forked-review.mjs');

/** `fail` plus how to continue: the run directory stays and `resume` picks up what is not done. */
export function failResumable(s, message) {
  fail(`${message}\nTo continue where it stopped: /review:pr resume   (or: node ${SCRIPT} resume ${s.slug})`);
}

export function fail(message) {
  throw new Error(message);
}

export const fmt = (n) => `$${n.toFixed(2)}`;

export function checkAngles(angles) {
  const bad = angles.filter((a) => !ANGLES.includes(a));
  if (bad.length) {
    fail(`unknown angle(s) ${bad.join(', ')}: use ${ANGLES.join(', ')}`);
  }
  // ANGLES is written by hand: catch an angle that has no skill before any process starts.
  const missing = angles.filter((a) => !existsSync(join(PLUGIN_ROOT, 'skills', 'pr', 'prompts', `${a}.md`)));
  if (missing.length) {
    fail(`no skills/pr/prompts/<angle>.md for: ${missing.join(', ')}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// State: state.json is how the commands of one run, each in its own shell, share what `prepare` found
// ---------------------------------------------------------------------------------------------------------------

export function load(slug) {
  if (!slug || !SLUG_RE.test(slug)) {
    fail(`no state for "${slug}": run prepare first`);
  }
  const p = runPaths(slug);
  if (!existsSync(p.state)) {
    fail(`no state for "${slug}": run prepare first`);
  }
  ensurePrivateDir(p.dir);
  const s = JSON.parse(readFileSync(p.state, 'utf8'));
  if (s.slug !== slug) {
    fail(`state.json slug mismatch for "${slug}"`);
  }
  if (Array.isArray(s.angles)) {
    checkAngles(s.angles);
  }
  return s;
}

export const save = (s) => writeFileSync(runPaths(s.slug).state, JSON.stringify(s));

/** Removes the whole private directory of this slug (state, reports, logs, spec) and any backend runtime dir. */
export function cleanup(slug) {
  load(slug); // refuses a slug with no state, so it cannot delete an arbitrary path
  const p = runPaths(slug);
  rmSync(p.dir, { recursive: true, force: true });
  rmSync(p.runtime, { recursive: true, force: true });
}
