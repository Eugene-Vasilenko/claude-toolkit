/**
 * Shared helpers for review backends: process spawning, version checks, coverage tracking, and formatting.
 */
import { spawn } from 'node:child_process';
import { resolve, sep } from 'node:path';

import { sh } from '../git.mjs';
import { fail } from '../run.mjs';

const activeChildren = new Set();

const isChildAlive = (child) => child.exitCode === null && child.signalCode === null;

/**
 * Terminates all active `exec()` child processes gracefully (SIGTERM, escalating to SIGKILL after `graceMs`).
 * Resolves once every tracked child has closed (or the post-SIGKILL fallback elapses).
 */
export async function terminateActiveChildren(graceMs = 2000) {
  const children = [...activeChildren];
  await Promise.all(
    children.map(
      (child) =>
        new Promise((resolveDone) => {
          if (!isChildAlive(child)) {
            activeChildren.delete(child);
            resolveDone();
            return;
          }
          let fallbackTimer;
          const finish = () => {
            clearTimeout(killTimer);
            clearTimeout(fallbackTimer);
            child.off('close', finish);
            child.off('error', finish);
            activeChildren.delete(child);
            resolveDone();
          };
          const killTimer = setTimeout(() => {
            if (isChildAlive(child)) {
              try {
                child.kill('SIGKILL');
              } catch {
                // already exited
              }
            }
            fallbackTimer = setTimeout(finish, 500);
            fallbackTimer.unref?.();
          }, graceMs);
          child.once('close', finish);
          child.once('error', finish);
          try {
            child.kill('SIGTERM');
          } catch {
            finish();
          }
        }),
    ),
  );
}

/** Synchronous last-resort SIGTERM for all active `exec()` children (for `process.on('exit')`). */
export function killActiveChildrenSync() {
  for (const child of activeChildren) {
    if (!isChildAlive(child)) continue;
    try {
      child.kill('SIGTERM');
    } catch {
      // already exited
    }
  }
}

/**
 * Runs a command to the end. Never rejects: a failed start comes back as `code: null` with the reason in `stderr`.
 * `onLine` gets every complete line of stdout while the process runs.
 */
export function exec(cmd, args, { cwd, env, stdin, onLine } = {}) {
  return new Promise((resolveDone) => {
    // No shell: prompts contain spaces and quotes, and quoting differs per OS.
    const child = spawn(cmd, args, {
      cwd,
      env,
      stdio: [stdin != null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    activeChildren.add(child);
    const untrack = () => activeChildren.delete(child);
    let stdout = '';
    let stderr = '';
    let pending = '';
    // Without this a multi-byte character split between two chunks turns into U+FFFD.
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk) => {
      stdout += chunk;
      if (onLine) {
        pending += chunk;
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        lines.forEach(onLine);
      }
    });
    child.stderr?.on('data', (chunk) => (stderr += chunk));
    child.on('error', (err) => {
      untrack();
      resolveDone({
        code: null,
        signal: null,
        spawnError: true,
        stdout,
        stderr: `${stderr}cannot start "${cmd}": ${err.message}`,
      });
    });
    child.on('close', (code, signal) => {
      untrack();
      if (onLine && pending) onLine(pending);
      if (signal) stderr += `${stderr && !stderr.endsWith('\n') ? '\n' : ''}terminated by ${signal}\n`;
      resolveDone({ code, signal: signal ?? null, spawnError: false, stdout, stderr });
    });
    if (stdin != null && child.stdin) {
      child.stdin.on('error', () => {
        // Process may exit before consuming stdin; handled by close/error events.
      });
      child.stdin.end(stdin);
    }
  });
}

/** Fails if `cmd --version` reports a semver older than `minParts` (e.g. `[2, 1, 257]`). Missing binary is ignored. */
export function checkMinVersion(cmd, minParts, reason) {
  let out;
  try {
    out = sh(cmd, ['--version'], process.cwd());
  } catch {
    return; // not on PATH under this name: the passes fail loudly at start
  }
  const v = /(\d+)\.(\d+)\.(\d+)/.exec(out)?.slice(1).map(Number);
  const i = v ? minParts.findIndex((n, k) => v[k] !== n) : -1;
  if (i >= 0 && v[i] < minParts[i]) {
    fail(`${cmd} ${v.join('.')} is too old: forked-review needs ${minParts.join('.')} or newer (${reason})`);
  }
}

/** Yields each valid JSON object from an NDJSON string, ignoring non-JSON lines. */
export function* parseJsonLines(text) {
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line);
    } catch {
      // not a JSON line
    }
  }
}

/** The refused commands as a line for the .err log; empty when nothing was refused. */
export const denialsNote = (denials) =>
  denials.length ? `\n[permission_denials] ${JSON.stringify(denials)}\n` : '';

/** The paths of the index entries (`{ path, first, last }`) whose lines lie inside the union of `ranges`. */
export function filesInRanges(index, ranges) {
  const merged = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return index.filter((f) => merged.some(([from, to]) => from <= f.first && f.last <= to)).map((f) => f.path);
}

/** Shared coverage accumulator for read/grep/truncation events across backends. */
export function createCoverageTracker({ file: diffFile, index = [], repo } = {}) {
  const normDiff = diffFile ? resolve(diffFile) : undefined;
  const normRepo = repo ? resolve(repo) : undefined;
  const sources = new Set();
  const lines = [];
  let greps = 0;
  let truncated = 0;
  return {
    recordRead(rawPath, offset, limit) {
      if (!rawPath) return;
      const p = normRepo ? resolve(normRepo, rawPath) : resolve(rawPath);
      if (normDiff && p === normDiff) {
        const start = Number(offset) || 1;
        lines.push([start, start + (Number(limit) || 2000) - 1]);
      } else if (!normRepo || p.startsWith(normRepo + sep)) {
        sources.add(p);
      }
    },
    recordGrep() {
      greps++;
    },
    recordTruncated() {
      truncated++;
    },
    finish() {
      return { diffFiles: filesInRanges(index, lines), sources: sources.size, greps, truncated };
    },
  };
}

/**
 * `coverage()` as one line. `total` is the number of changed files; `inherited` are the files a fork already
 * knew from the baseline session it was forked from.
 */
export function fmtCoverage(c, denied, total, inherited = []) {
  const diffFiles = new Set([...inherited, ...c.diffFiles]).size;
  return (
    `diff ${diffFiles}${total ? `/${total}` : ''} files${inherited.length ? ` (${inherited.length} from the baseline)` : ''}, ` +
    `${c.sources} other files read, ${c.greps} grep, ${c.truncated} truncated, ${denied} denied`
  );
}
