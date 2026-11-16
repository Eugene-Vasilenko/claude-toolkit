// Command: prepare
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { resolveBackend } from '../backends/index.mjs';
import { changedFileCount, nearestParent, planShards, readDiffIndex, sh, untrackedFiles, writeDiffFiles } from '../git.mjs';
import { MAX_PARTS, SCOPES, checkAngles, fail, runPaths, save } from '../run.mjs';

/**
 * The PR of the current branch with everything `prepare` needs, from one `gh` call. Undefined when there is no PR or
 * no `gh`; any other `gh` failure (auth, network) is a warning, not a silent "no PR".
 */
function findPr(worktree) {
  try {
    return JSON.parse(
      sh(
        'gh',
        ['pr', 'view', '--json', 'number,url,title,body,baseRefName,baseRefOid,headRefOid,closingIssuesReferences'],
        worktree,
      ),
    );
  } catch (e) {
    const msg = String(e.stderr ?? '');
    if (e.code !== 'ENOENT' && !/no pull requests found|none of the git remotes/i.test(msg)) {
      console.error(`warning: gh failed, reviewing without the PR text (${msg.trim().split('\n')[0] || e.message})`);
    }
    return undefined;
  }
}

/** The base branch: the PR's, else --base, else the nearest parent branch. */
function resolveBase(opts, pr, worktree, branch) {
  const optBase = opts.get('base')?.replace(/^origin\//, '');
  if (pr && optBase && optBase !== pr.baseRefName) {
    fail(`--base ${optBase} contradicts the PR base ${pr.baseRefName}: drop --base`);
  }
  return pr?.baseRefName ?? optBase ?? nearestParent(worktree, branch);
}

function hasCommit(worktree, rev) {
  try {
    sh('git', ['cat-file', '-e', `${rev}^{commit}`], worktree);
    return true;
  } catch {
    return false;
  }
}

/** Spec = PR text + linked issue (closing reference) + optional --spec file. Empty when none exist. */
function buildSpec(pr, worktree, specFile) {
  const parts = [];
  if (pr) {
    parts.push(`# PR #${pr.number}: ${pr.title}\nSource: ${pr.url}\n${pr.body}`);
    // The URL, not the number: the issue may live in another repository.
    const issue = String(pr.closingIssuesReferences?.[0]?.url ?? '');
    if (issue) {
      try {
        const i = JSON.parse(sh('gh', ['issue', 'view', issue, '--json', 'number,url,title,body'], worktree));
        parts.push(`# Issue #${i.number}: ${i.title}\nSource: ${i.url}\n${i.body}`);
      } catch {
        console.error(`warning: the linked issue ${issue} could not be read, the spec has the PR text only`);
      }
    }
  }
  if (specFile) {
    let text;
    try {
      text = readFileSync(resolve(process.cwd(), specFile), 'utf8').trim();
    } catch (e) {
      fail(`cannot read --spec file "${specFile}": ${e.message}`);
    }
    if (!text) {
      console.error(`warning: --spec file "${specFile}" is empty`);
    } else {
      parts.push(`# Task Specification\nSource: ${specFile}\n${text}`);
    }
  }
  return parts.join('\n\n');
}

export function prepare(opts) {
  const backend = resolveBackend(opts.get('backend'));
  backend.check();
  const worktree = sh('git', ['rev-parse', '--show-toplevel'], process.cwd());
  const pr = opts.has('local') ? undefined : findPr(worktree);
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'], worktree);
  // A random suffix: two runs on the same branch (or same-named branches of different repos) never share a directory.
  // A slug must start with a word character (a leading '-' would read as a flag): a branch named in non-ASCII
  // letters loses them all, hence the fallback.
  const name = pr ? `pr${pr.number}` : branch.replace(/[^\w.-]/g, '-').replace(/^[-.]+/, '') || 'branch';
  const slug = `${name}-${randomBytes(3).toString('hex')}`;
  const base = resolveBase(opts, pr, worktree, branch);

  const head = sh('git', ['rev-parse', 'HEAD'], worktree);
  if (pr && head !== pr.headRefOid) {
    // A stale or unpushed local branch would be reviewed silently otherwise.
    fail('local HEAD is not the PR head: fetch, pull or push so the branch matches the PR');
  }
  // The PR's own base commit when this clone has it (a stale origin/<base> would show other people's commits), else origin/<base>, else local <base>.
  const ref =
    pr?.baseRefOid && hasCommit(worktree, pr.baseRefOid)
      ? pr.baseRefOid
      : !hasCommit(worktree, `refs/remotes/origin/${base}`) && hasCommit(worktree, base)
        ? base
        : `origin/${base}`;

  const scope = opts.get('scope') ?? 'committed';
  if (!SCOPES.includes(scope)) {
    fail(`unknown scope "${scope}": use committed, working-tree or both`);
  }
  const angles = [...new Set((opts.get('angles') ?? '').split(',').filter(Boolean))];
  checkAngles(angles);
  const changedFiles = changedFileCount(worktree, ref, scope);
  if (changedFiles === 0) {
    fail(`nothing to review: scope "${scope}" has no changes`);
  }
  const untracked = scope === 'committed' ? [] : untrackedFiles(worktree);
  if (untracked.length) {
    console.error(`warning: ${untracked.length} untracked file(s) are not in the diff and will not be reviewed (git add them first)`);
  }
  const { parts, grown } = planShards(worktree, ref, scope, MAX_PARTS);
  if (grown) {
    console.error(
      `warning: the diff needs more than ${MAX_PARTS} parts of the usual size, so parts are bigger than a baseline reads in full: ` +
        'it reads the heaviest files first and names the rest as unread. Raise REVIEW_MAX_SHARDS to cover more.',
    );
  }

  const p = runPaths(slug);
  mkdirSync(p.dir, { mode: 0o700 });
  // From here a failure removes the directories: cleanup needs state.json, which is written last.
  try {
    backend.prepare?.(slug);
    if (opts.get('hint')) {
      writeFileSync(p.hint, opts.get('hint'));
    }
    const spec = buildSpec(pr, worktree, opts.get('spec'));
    if (spec) {
      writeFileSync(p.spec, spec);
    }
    if (scope !== 'working-tree') {
      const commits = sh('git', ['log', '--oneline', `${ref}..HEAD`], worktree);
      if (commits) {
        writeFileSync(p.commits, `${commits}\n`);
      }
    }
    parts.forEach((paths, i) =>
      writeDiffFiles(p.diff(i), p.files(i), worktree, ref, scope, parts.length > 1 ? paths : undefined),
    );
    if (parts.length > 1) {
      const rows = parts.flatMap((_, i) =>
        readDiffIndex(p.files(i)).map(
          ({ path, first, last }) => `${path}\tpart ${i + 1}\tdiff-${i}.patch:${first}-${last}`,
        ),
      );
      writeFileSync(p.allFiles, `${rows.join('\n')}\n`);
    }

    save({
      slug,
      backend: backend.name,
      worktree,
      base,
      scope,
      hasSpec: Boolean(spec),
      hasHint: Boolean(opts.get('hint')),
      head,
      angles,
      shards: parts.map(() => ({})), // session, cost, covered files: filled by `baseline`
    });
    console.log(
      `slug=${slug} backend=${backend.name} base=${base} scope=${scope} spec=${spec ? 'yes' : 'no'} parts=${parts.length} angles=${angles.join(',') || 'auto'}`,
    );
  } catch (e) {
    rmSync(p.dir, { recursive: true, force: true });
    rmSync(p.runtime, { recursive: true, force: true });
    throw e;
  }
}
