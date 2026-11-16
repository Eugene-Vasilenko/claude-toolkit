/**
 * Backend registry and auto-detection.
 * Each backend implements: name, costIncludesBase, check(), setup(s), teardown(s), run(opts),
 * parseResult(stdout), parseProgress(line), parseCoverage(stdout, diff).
 */
import { sh } from '../git.mjs';
import { fail } from '../run.mjs';
import claude from './claude.mjs';
import opencode from './opencode.mjs';

const REGISTRY = { claude, opencode };
export const BACKENDS = Object.keys(REGISTRY);

function hasBin(cmd) {
  try {
    sh(cmd, ['--version'], process.cwd());
    return true;
  } catch {
    return false;
  }
}

/** Resolves `--backend` / `REVIEW_BACKEND` / `auto` into a backend adapter. */
export function resolveBackend(requested) {
  const raw = (requested || process.env.REVIEW_BACKEND || 'auto').trim().toLowerCase();
  if (raw !== 'auto') {
    const b = REGISTRY[raw];
    if (!b) {
      fail(`unknown backend "${raw}": use ${[...BACKENDS, 'auto'].join(', ')}`);
    }
    return b;
  }
  // Prefer the host agent when its marker env vars are present.
  if (process.env.OPENCODE || process.env.OPENCODE_CLIENT || process.env.OPENCODE_PID) {
    return opencode;
  }
  if (process.env.CLAUDECODE || process.env.CLAUDE_CODE_ENTRYPOINT) {
    return claude;
  }
  // Fallback: claude first (preserves default behavior), then opencode.
  if (hasBin('claude')) return claude;
  if (hasBin('opencode')) return opencode;
  return claude;
}

/** Returns the backend saved in `state.json` (defaults to `claude` for runs created before multi-backend). */
export function getBackend(s) {
  const name = s?.backend || 'claude';
  const b = REGISTRY[name];
  if (!b) {
    fail(`unknown backend "${name}" in state.json: use ${BACKENDS.join(', ')}`);
  }
  return b;
}

/** Runs `fn` with the backend's setup/teardown lifecycle active. */
export async function withBackend(s, fn) {
  const backend = getBackend(s);
  await backend.setup(s);
  try {
    return await fn(backend);
  } finally {
    await backend.teardown(s);
  }
}
