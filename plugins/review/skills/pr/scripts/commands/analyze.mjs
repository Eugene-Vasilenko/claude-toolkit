// Command: analyze (angles in parallel, then consolidation)
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { withBackend } from '../backends/index.mjs';
import { checkHead } from '../git.mjs';
import { limitHit, partArg, pathArg, runPass, specArg, stagePrompt } from '../pass.mjs';
import { ANGLES, COLD, LIMIT, WHOLE, checkAngles, fail, failResumable, fmt, runPaths, save } from '../run.mjs';

const passLine = (name, r, file) =>
  `${name} ${r.status} ${existsSync(file) ? 'file' : 'nofile'} cost=${fmt(r.cost)} turns=${r.turns ?? '-'} cache=${r.cache ?? '-'}% | ${r.coverage}${r.reason ? ` | ${r.reason}` : ''}`;

/** Formats a list of `{ name, status }` passes into one reports file; failed passes are named, never treated as clean. */
function formatReports(p, entries) {
  return entries
    .map(({ name, status }) =>
      existsSync(p.report(name))
        ? `===== ${name} (${status})\n${readFileSync(p.report(name), 'utf8')}`
        : `===== ${name} FAILED: no report`,
    )
    .join('\n\n');
}

/** A report saved by an earlier run of this slug (a partial one too): a resumed run does not redo it. */
const reusable = (out) => existsSync(out) && readFileSync(out, 'utf8').trim() !== '';

const reusedResult = (out) => ({
  status: existsSync(`${out}.partial`) ? 'partial' : 'reused',
  reused: true,
  cost: 0,
  coverage: 'report from an earlier run',
});

/** True when an angle report starts with its clean-result token (`NO_<ANGLE>_ISSUES`). */
const isCleanReport = (file) =>
  existsSync(file) && /^NO_[A-Z_]+_ISSUES\b/.test(readFileSync(file, 'utf8').trimStart());

const formatLines = (p, runs) => runs.map((r) => passLine(r.name, r, p.report(r.name))).join('\n');

/**
 * Runs a priority queue of tasks with at most `limit` concurrent workers.
 * Each task receives the queue so it can `unshift` urgent follow-ups (e.g. per-part consolidation while cache is warm).
 */
function runQueue(initialTasks, limit) {
  const queue = [...initialTasks];
  let active = 0;
  return new Promise((resolve, reject) => {
    let settled = false;
    const pump = () => {
      if (settled) return;
      while (active < limit && queue.length > 0) {
        const task = queue.shift();
        active++;
        Promise.resolve()
          .then(() => task(queue))
          .then(
            () => {
              active--;
              pump();
            },
            (err) => {
              settled = true;
              reject(err);
            },
          );
      }
      if (active === 0 && queue.length === 0) {
        settled = true;
        resolve();
      }
    };
    pump();
  });
}

/**
 * Stage 1 (map) for one part of a multi-part PR: verifies and filters that part's angle findings in a fork of its
 * warm baseline. Called as soon as the part's forked angles finish, before its prompt cache can expire.
 */
async function consolidateOnePart(s, p, part, entries) {
  const partReports = p.partReports(part);
  writeFileSync(partReports, formatReports(p, entries));
  const name = `consolidate-${part + 1}`;
  const out = p.report(name);
  // Reuse a saved part summary only if no angle in this part produced a fresh report in this invocation.
  if (reusable(out) && entries.every((e) => e.reused || !existsSync(p.report(e.name)))) {
    return { name, part, ...reusedResult(out) };
  }
  const allClean =
    entries.length > 0 &&
    entries.every((e) => (e.status === 'done' || e.status === 'reused') && isCleanReport(p.report(e.name)));
  if (allClean) {
    rmSync(out, { force: true });
    rmSync(`${out}.partial`, { force: true });
    return { name, part, status: 'skipped', cost: 0, coverage: 'all angles clean (NO_*_ISSUES)' };
  }
  if (!entries.some((e) => existsSync(p.report(e.name)))) {
    return { name, part, status: 'error', cost: 0, coverage: 'no angle reports to consolidate', reason: '' };
  }
  const res = await runPass(
    s,
    name,
    stagePrompt(s, 'consolidate-part', partArg(s, part), pathArg('reports', partReports), specArg(s)),
    { cold: false, stage: 'consolidate', out, part },
  );
  return { name, part, ...res };
}

/** Writes the combined Stage 2 input (`reports.md`) from per-part summaries and whole-PR angle reports. */
function writeCombinedReports(p, partRuns, angleRuns) {
  const sections = partRuns.map((r) => {
    const file = p.report(r.name);
    if (r.status !== 'skipped' && existsSync(file)) {
      return `===== ${r.name} (${r.status})\n${readFileSync(file, 'utf8')}`;
    }
    const label = r.status === 'skipped' ? 'all angles clean' : 'raw — per-part consolidation failed';
    return `===== part ${r.part + 1} (${label})\n${readFileSync(p.partReports(r.part), 'utf8')}`;
  });
  const wholeRuns = angleRuns.filter((r) => r.whole);
  if (wholeRuns.length) {
    sections.push(formatReports(p, wholeRuns));
  }
  writeFileSync(p.reports, sections.join('\n\n'));
}

/**
 * Orders angle jobs for `runQueue`:
 * - Multi-part: whole-PR cold angles first (start at t=0), then per-part angles part-major so each shard finishes
 *   its forks and triggers `consolidate-part` while its baseline cache is warm.
 * - Within each part (and for single-part PRs): cold angles before warm angles, and `correctness` first among
 *   forked angles (the slowest angle) to avoid a single-pass tail, preserving relative order of the rest.
 */
export function buildJobs(angles, shardCount) {
  const multi = shardCount > 1;
  const orderPartAngles = (list) => {
    const cold = list.filter((a) => COLD.has(a));
    const warm = list.filter((a) => !COLD.has(a));
    return [...cold, ...warm.filter((a) => a === 'correctness'), ...warm.filter((a) => a !== 'correctness')];
  };
  const wholeJobs = multi
    ? angles.filter((a) => WHOLE.has(a)).map((a) => ({ a, part: 0, name: a, whole: true }))
    : [];
  const partAngles = orderPartAngles(multi ? angles.filter((a) => !WHOLE.has(a)) : angles);
  const partJobs = Array.from({ length: shardCount }, (_, part) =>
    partAngles.map((a) => ({ a, part, name: multi ? `${a}-${part + 1}` : a, whole: false })),
  ).flat();
  return [...wholeJobs, ...partJobs];
}

/**
 * Runs every angle on every part (a priority queue; a WHOLE angle once on the whole PR), then the consolidation pass.
 * For multi-part PRs, each part's Stage 1 consolidation is queued at the front as soon as its forked angles finish.
 * A pass whose report is already saved is not run again. Writes final.md or fails (resumable).
 */
async function pipeline(s, p, angles, extraCost) {
  const multi = s.shards.length > 1;
  const jobs = buildJobs(angles, s.shards.length);

  const angleRuns = new Array(jobs.length);
  const partRuns = new Array(s.shards.length);
  const remainingByPart = new Array(s.shards.length).fill(0);
  if (multi) {
    for (const job of jobs) {
      if (!job.whole) remainingByPart[job.part]++;
    }
  }

  const tasks = jobs.map((job, idx) => async (queue) => {
    const out = p.report(job.name);
    if (reusable(out)) {
      angleRuns[idx] = { ...job, ...reusedResult(out) };
    } else {
      // Invalidate any saved per-part summary before running a fresh angle pass so interrupted resumes never reuse stale data.
      if (multi && !job.whole) {
        const partSummary = p.report(`consolidate-${job.part + 1}`);
        rmSync(partSummary, { force: true });
        rmSync(`${partSummary}.partial`, { force: true });
      }
      // A cold angle has no baseline: it gets the diff and file table of its part (only the table of the whole PR, for a WHOLE one).
      const cold = COLD.has(job.a);
      const files = job.whole ? p.allFiles : p.files(job.part);
      const res = await runPass(
        s,
        job.name,
        stagePrompt(
          s,
          job.a,
          !job.whole && partArg(s, job.part),
          cold && specArg(s),
          cold && !job.whole && pathArg('diff', p.diff(job.part)),
          cold && pathArg('files', files),
          cold && job.whole && existsSync(p.parts) && pathArg('parts', p.parts),
        ),
        {
          cold,
          stage: cold ? 'coldAngle' : 'angle',
          out,
          part: job.part,
          whole: job.whole,
        },
      );
      angleRuns[idx] = { ...job, ...res };
    }

    if (multi && !job.whole && --remainingByPart[job.part] === 0 && !limitHit()) {
      const part = job.part;
      const entries = angleRuns.filter((r) => r && !r.whole && r.part === part);
      queue.unshift(async () => {
        partRuns[part] = await consolidateOnePart(s, p, part, entries);
      });
    }
  });

  await runQueue(tasks, LIMIT);

  const ranParts = partRuns.filter(Boolean);
  if (limitHit()) {
    // The account limit: a consolidation of what is left would be a thin report, and it would hit the limit too.
    const lines = [formatLines(p, angleRuns.filter(Boolean))];
    if (ranParts.length) lines.push(formatLines(p, ranParts));
    console.error(lines.join('\n'));
    failResumable(s, `Stopped: ${limitHit()}`);
  }
  if (!angleRuns.some((r) => existsSync(p.report(r.name)))) {
    // Nothing to consolidate: do not pay for an empty consolidation.
    console.error(formatLines(p, angleRuns));
    failResumable(s, 'Every angle pass failed: see the lines above and the .err files');
  }

  const hasPartAngles = multi && angleRuns.some((r) => !r.whole);
  if (hasPartAngles) {
    writeCombinedReports(p, ranParts, angleRuns);
  } else {
    writeFileSync(p.reports, formatReports(p, angleRuns));
  }

  // Not reused: it reads reports.md, which may have changed.
  // For multi-part PRs, final consolidation is a cold whole-PR synthesis pass over the verified per-part summaries.
  const consolidate = await runPass(
    s,
    'consolidate',
    stagePrompt(s, 'consolidate', pathArg('reports', p.reports), specArg(s), multi && pathArg('parts', p.parts)),
    {
      cold: multi,
      whole: multi,
      stage: 'consolidate',
      out: p.final,
    },
  );

  if (consolidate.status === 'partial' && existsSync(p.final)) {
    writeFileSync(p.final, `> Warning: the consolidation hit its turn limit, so findings may be unverified or unfiltered.\n\n${readFileSync(p.final, 'utf8')}`);
  }

  const baselines = s.shards.reduce((n, shd) => n + shd.cost, 0);
  const total = baselines + extraCost + [...angleRuns, ...ranParts, consolidate].reduce((n, r) => n + r.cost, 0);
  console.error(
    [
      formatLines(p, [...angleRuns, ...ranParts]),
      passLine('consolidate', consolidate, p.final),
      `total cost (all baselines + the passes of this run, client-side estimate): ${fmt(total)}`,
    ].join('\n'),
  );
  if (!existsSync(p.final)) {
    failResumable(s, `No final report${consolidate.reason ? `: ${consolidate.reason}` : ''}, see ${p.file('consolidate.err')}`);
  }
}

/**
 * Forks the baseline into the analyze pass (it only names the angles), runs the pipeline, and prints the final report.
 * Leaves the run directory intact (use `cleanup` to remove it manually).
 */
export async function analyze(s) {
  if (!s.shards.every((shd) => shd.session)) {
    fail('run baseline first');
  }
  checkHead(s);
  const p = runPaths(s.slug);
  await withBackend(s, async () => {
    let angles = s.angles;
    let cost = 0;
    // With --angles the user named them: no analyze fork. A resumed run reuses the angles of the earlier one.
    if (angles.length === 0) {
      const out = p.analyze;
      const named = (text) => [...new Set(/^ANGLES:\s*(.+)$/m.exec(text)?.[1].split(/[\s,]+/).filter(Boolean) ?? [])];
      // Reused only when every angle in it is known: a bad saved answer would fail every resume the same way.
      const saved = existsSync(out) ? named(readFileSync(out, 'utf8')) : [];
      let status = 'reused';
      if (!(saved.length && saved.every((a) => ANGLES.includes(a)))) {
        const a = await runPass(
          s,
          'analyze',
          stagePrompt(
            s,
            'analyze',
            s.hasHint && pathArg('hint', p.hint),
            existsSync(p.commits) && pathArg('commits', p.commits),
            s.shards.length > 1 && pathArg('all', p.allFiles),
            s.shards.length > 1 && existsSync(p.parts) && pathArg('parts', p.parts),
          ),
          { stage: 'analyze', out },
        );
        cost = a.cost;
        status = a.status;
        if (limitHit()) {
          failResumable(s, `Stopped: ${limitHit()}`);
        }
      }
      const text = existsSync(out) ? readFileSync(out, 'utf8') : '';
      angles = named(text);
      checkAngles(angles);
      if (angles.length === 0) {
        fail(`analyze (${status}) named no angles: see ${p.file('analyze.err')} and ${p.file('analyze.jsonl')}`);
      }
      console.log(text.trim().replace(/^ANGLES:/m, 'Angles:') + '\n');
    }
    await pipeline(s, p, angles, cost);
    console.log(readFileSync(p.final, 'utf8'));
  });
  s.done = true;
  save(s);
}
