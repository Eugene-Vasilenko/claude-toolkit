/**
 * Git helpers for the review runner: running commands, picking the base branch, and writing the diff files the
 * baseline reads.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path/posix';

/** Runs a command and returns its trimmed stdout; throws if it fails. */
export function sh(cmd, args, cwd) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** A resumed run must see the code `prepare` saw: the saved sessions, reports and diff files are of that commit. */
export function checkHead(s) {
  if (sh('git', ['rev-parse', 'HEAD'], s.worktree) !== s.head) {
    throw new Error('HEAD moved since prepare: run prepare again');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Which diff, which base
// ---------------------------------------------------------------------------------------------------------------

/**
 * `git diff` arguments for the review scope, as defined in references/review-output.md. `base` is a ref (the PR's
 * base commit, or `origin/<branch>`). `both` is the working
 * tree against the merge-base: comparing it with the tip of the base would show the base's newer commits as
 * reverted changes.
 */
function diffArgs(worktree, base, scope) {
  if (scope === 'working-tree') return ['HEAD'];
  if (scope === 'both') return [sh('git', ['merge-base', base, 'HEAD'], worktree)];
  return [`${base}...HEAD`];
}

export function changedFileCount(worktree, base, scope) {
  return sh('git', ['-c', 'core.quotePath=false', 'diff', '--name-only', ...diffArgs(worktree, base, scope)], worktree).split('\n').filter(Boolean).length;
}

// No PR and no --base: the parent is the remote branch with the fewest commits behind HEAD.
export function nearestParent(worktree, branch) {
  const refs = sh('git', ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'], worktree)
    .split('\n')
    .filter((r) => r && r !== 'origin' && r !== 'origin/HEAD' && r !== `origin/${branch}`)
    .map((r) => ({
      name: r.slice('origin/'.length),
      ahead: Number(sh('git', ['rev-list', '--count', `${r}..HEAD`], worktree)),
    }))
    .filter((r) => r.ahead > 0)
    .sort((a, b) => a.ahead - b.ahead);
  if (!refs.length) {
    throw new Error('no PR and no parent branch found: pass --base <branch>');
  }
  if (refs[1]?.ahead === refs[0].ahead) {
    throw new Error(
      `ambiguous parent (${refs[0].name}, ${refs[1].name}, ${refs[0].ahead} commits each): pass --base <branch>`,
    );
  }
  console.log(`base=${refs[0].name} (auto: nearest parent, ${refs[0].ahead} commits)`);
  return refs[0].name;
}

// ---------------------------------------------------------------------------------------------------------------
// The diff as files for the baseline
//
// A Bash result over ~30 KB reaches the model only as a short preview, so a big diff cannot be read with
// `git diff` in the baseline. The runner writes it to files the baseline reads with Read instead:
// - diff.patch: the per-file blocks, heaviest first, so the part worth reading is one contiguous prefix;
// - files.tsv: every file with its place in diff.patch, and which lines to read.
// ---------------------------------------------------------------------------------------------------------------

// The baseline reads at most this much of the diff; a bigger diff is read heaviest files first.
const DIFF_BUDGET_BYTES = 150_000;
// Generated lockfiles are huge and say nothing a reviewer can check: they stay in the table but are not read.
const LOCKFILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|composer\.lock|Gemfile\.lock|go\.sum)$/;
// One Read call returns at most 25,000 tokens (~2.5 bytes per token in dense code), so a Read range stays well below.
const READ_CHUNK_BYTES = 45_000;

/** Untracked files: `git diff` never shows them, so a working-tree review does not cover them. */
export const untrackedFiles = (worktree) =>
  sh('git', ['ls-files', '--others', '--exclude-standard'], worktree).split('\n').filter(Boolean);

/** The diff split into one block per file, heaviest (most changed lines) first. `only`: a Set of paths to keep. */
function diffBlocks(worktree, base, scope, only) {
  const text = execFileSync(
    'git',
    ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', ...diffArgs(worktree, base, scope)],
    { cwd: worktree, encoding: 'utf8', maxBuffer: 1 << 30 },
  );
  return text
    .split(/^(?=diff --git )/m)
    .filter((b) => b.startsWith('diff --git '))
    .map((b) => {
      const lines = b.replace(/\n$/, '').split('\n');
      const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
      return {
        path: /^diff --git a\/.* b\/(.*)$/.exec(lines[0])?.[1] ?? lines[0],
        text: lines.join('\n') + '\n',
        lines: lines.length,
        bytes: Buffer.byteLength(b),
        lock: LOCKFILE.test(/^diff --git a\/.* b\/(.*)$/.exec(lines[0])?.[1] ?? ''),
        // Lines before the first hunk are the file header (--- / +++), not changes; a file with no hunk has none.
        changed: firstHunk < 0 ? 0 : lines.slice(firstHunk).filter((l) => /^[+-]/.test(l)).length,
      };
    })
    .filter((b) => !only || only.has(b.path))
    .sort((a, b) => Number(a.lock) - Number(b.lock) || b.changed - a.changed);
}

// Tail-merge tolerance: avoid spawning an extra shard when total non-lockfile bytes fit within 10% over (k - 1) parts.
const TAIL_TOLERANCE = 1.1;

function canPack(units, k, cap) {
  let parts = 1;
  let sum = 0;
  for (const u of units) {
    if (sum > 0 && sum + u.weight > cap) {
      parts++;
      sum = 0;
    }
    sum += u.weight;
  }
  return parts <= k;
}

/**
 * Partitions diff blocks into `<= maxParts` evenly balanced contiguous parts in path order. Consecutive files in the
 * same directory stay together as an atomic unit when the directory fits the per-part target weight; lockfiles have
 * weight 0 so they never inflate a part or force extra shards.
 */
export function partitionBlocks(blocks, maxParts, budget = DIFF_BUDGET_BYTES) {
  const sorted = [...blocks].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const weight = (b) => (b.lock ? 0 : b.bytes);
  const totalBytes = sorted.reduce((n, b) => n + weight(b), 0);

  if (!sorted.length || maxParts <= 1 || totalBytes <= budget) {
    return { parts: sorted.length ? [sorted.map((b) => b.path)] : [], grown: false };
  }

  let k = Math.min(maxParts, Math.ceil(totalBytes / budget));
  if (k > 1 && totalBytes <= (k - 1) * budget * TAIL_TOLERANCE) {
    k -= 1;
  }

  const target = Math.ceil(totalBytes / k);
  const units = [];
  for (let i = 0; i < sorted.length; ) {
    const dir = dirname(sorted[i].path);
    let j = i + 1;
    let dirWeight = weight(sorted[i]);
    while (j < sorted.length && dirname(sorted[j].path) === dir) {
      dirWeight += weight(sorted[j]);
      j++;
    }
    if (dirWeight <= target) {
      units.push({ paths: sorted.slice(i, j).map((b) => b.path), weight: dirWeight });
    } else {
      for (let m = i; m < j; m++) {
        units.push({ paths: [sorted[m].path], weight: weight(sorted[m]) });
      }
    }
    i = j;
  }

  let lo = Math.max(...units.map((u) => u.weight));
  let hi = totalBytes;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (canPack(units, k, mid)) hi = mid;
    else lo = mid + 1;
  }

  const parts = [];
  let sum = 0;
  let heaviest = 0;
  for (const u of units) {
    if (!parts.length || (sum > 0 && sum + u.weight > lo)) {
      parts.push([]);
      sum = 0;
    }
    parts.at(-1).push(...u.paths);
    sum += u.weight;
    if (sum > heaviest) heaviest = sum;
  }

  return { parts, grown: k === maxParts && heaviest > budget * TAIL_TOLERANCE };
}

/**
 * Splits a diff too big for one baseline into balanced parts of at most DIFF_BUDGET_BYTES, each a list of paths.
 * Files are ordered by path so a directory stays in one part when it fits. More than `maxParts` parts: parts grow
 * evenly (`grown`: a part may then be more than a baseline reads in full). A small diff is one part.
 */
export function planShards(worktree, base, scope, maxParts) {
  return partitionBlocks(diffBlocks(worktree, base, scope), maxParts);
}

/**
 * Line ranges `[first, last]` (1-based) of the first `blocks`, each small enough for one Read call. A range ends at
 * a file boundary where it can; a single file bigger than a range is cut by lines.
 */
function chunkRanges(blocks, limitBytes) {
  const ranges = [];
  let start = 1;
  let bytes = 0;
  let line = 1; // the next line to place
  const close = () => {
    if (line > start) ranges.push([start, line - 1]);
    start = line;
    bytes = 0;
  };
  for (const b of blocks) {
    if (bytes > 0 && bytes + b.bytes > limitBytes) close();
    if (b.bytes <= limitBytes) {
      line += b.lines;
      bytes += b.bytes;
      continue;
    }
    for (const text of b.text.split('\n').slice(0, -1)) {
      const n = Buffer.byteLength(text) + 1;
      if (bytes > 0 && bytes + n > limitBytes) close();
      line++;
      bytes += n;
    }
  }
  close();
  return ranges;
}

/**
 * One row per file (path, changed lines, first line in diff.patch, line count, cumulative % of changes) and how
 * much of diff.patch to read (as Read ranges): all of it when it fits the budget, otherwise the heaviest files until
 * the budget (the first file is always read; lockfiles never).
 */
function readingPlan(blocks) {
  const totalChanged = blocks.reduce((n, b) => n + b.changed, 0) || 1;
  const totalBytes = blocks.reduce((n, b) => n + b.bytes, 0);
  const rows = [];
  let nextLine = 1;
  let changed = 0;
  let bytes = 0;
  let readFiles = 0;
  for (const b of blocks) {
    const firstLine = nextLine;
    nextLine += b.lines;
    changed += b.changed;
    bytes += b.bytes;
    rows.push(`${b.path}\t${b.changed}\t${firstLine}\t${b.lines}\t${Math.round((100 * changed) / totalChanged)}`);
    if (!b.lock && (totalBytes <= DIFF_BUDGET_BYTES || readFiles === 0 || bytes <= DIFF_BUDGET_BYTES)) {
      readFiles++;
    }
  }
  return {
    rows,
    readFiles,
    readRanges: chunkRanges(blocks.slice(0, readFiles), READ_CHUNK_BYTES),
    totalChanged,
    totalBytes,
    totalLines: nextLine - 1,
  };
}

/** `paths`: write only these files (one part of a big diff); a rename whose old path is in another part reads as an add. */
export function writeDiffFiles(diffFile, filesFile, worktree, base, scope, paths) {
  const blocks = diffBlocks(worktree, base, scope, paths && new Set(paths));
  writeFileSync(diffFile, blocks.map((b) => b.text).join(''));
  const plan = readingPlan(blocks);
  writeFileSync(
    filesFile,
    [
      `# ${blocks.length} files, ${plan.totalChanged} changed lines, diff.patch is ${Math.round(plan.totalBytes / 1000)} KB, ${plan.totalLines} lines.`,
      `# READ (${plan.readFiles} of ${blocks.length} files, heaviest first), one Read call per range, in order: ${plan.readRanges.map(([from, to]) => `offset=${from} limit=${to - from + 1}`).join('; ') || 'nothing'}. The rest: skim by name here, open on demand.`,
      '# path\tchanged lines\tfirst line in diff.patch\tline count\tcumulative % of changed lines',
      ...plan.rows,
    ].join('\n') + '\n',
  );
}

/** files.tsv as `{ path, first, last }` per changed file: where its block lies in diff.patch (1-based lines). */
export function readDiffIndex(filesFile) {
  return readFileSync(filesFile, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const [path, , first, count] = l.split('\t');
      return { path, first: Number(first), last: Number(first) + Number(count) - 1 };
    });
}
