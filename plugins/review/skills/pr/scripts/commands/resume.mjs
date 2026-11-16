// Command: resume
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { checkHead, sh } from '../git.mjs';
import { SLUG_RE, TMP, ensurePrivateDir, fail, load, save } from '../run.mjs';
import { analyze } from './analyze.mjs';
import { baseline } from './baseline.mjs';

/** The newest unfinished run directory of this worktree, or undefined. */
function findRun(worktree) {
  let best;
  for (const d of readdirSync(TMP)) {
    if (!d.startsWith('review-') || d.startsWith('review-rt-')) continue;
    const dir = join(TMP, d);
    try {
      ensurePrivateDir(dir);
      const s = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
      if (!s.slug || !SLUG_RE.test(s.slug) || d !== `review-${s.slug}` || s.done) continue;
      const time = statSync(dir).mtimeMs;
      if (s.worktree === worktree && (!best || time > best.time)) best = { slug: s.slug, time };
    } catch {
      // not a run of ours, or not readable (another user's, 0700): skip
    }
  }
  return best?.slug;
}

/** Continues an unfinished run: the baseline parts that are missing, then analyze (which reuses the finished reports). */
export async function resume(slug) {
  const worktree = sh('git', ['rev-parse', '--show-toplevel'], process.cwd());
  slug ??= findRun(worktree);
  if (!slug) {
    fail('no unfinished run of this worktree to resume: start one with /review:pr');
  }
  const s = load(slug);
  checkHead(s);
  console.error(`Resuming ${slug}${s.limit ? ` (it stopped on: ${s.limit})` : ''}`);
  delete s.limit;
  delete s.done;
  save(s);
  await baseline(s);
  await analyze(s);
}
