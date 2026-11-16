/**
 * Isolated OpenCode V2 server lifecycle: private runtime directory, read-only agent config,
 * credential seeding via `opencode auth export/import`, and ephemeral `opencode serve`.
 *
 * Isolation model (parity with Claude Code's `--setting-sources user --strict-mcp-config`):
 * - `OPENCODE_DISABLE_PROJECT_CONFIG=1` and `OPENCODE_DISABLE_CLAUDE_CODE=1` ignore repo config/instructions.
 * - Control-plane config (`oc-config/`) and SQLite DB (`opencode.db`) live in a separate `0o700` `runtimeDir`
 *   outside `slugDir`, so reviewers confined to `<slugDir>/*` can never read or grep credentials or provider configs.
 * - Per-stage read-only agents deny everything except `read`, `glob`, `grep` and `external_directory` for `<slugDir>/*`,
 *   with policies denying MCPs, plugins, websearch, and desktop browser tools.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { TURNS, chmodQuiet, ensurePrivateDir, runPaths } from '../run.mjs';
import { killActiveChildrenSync, terminateActiveChildren } from './common.mjs';

const SERVE_READY_TIMEOUT_MS = 20_000;
const LISTEN_URL_RE = /listening on (http:\/\/127\.0\.0\.1:\d+)/i;

// Active ephemeral server for the current process: { child, url, env, detach, isClosed }
let server = null;

export const getServer = () => server;

/** Strips BOM, JSONC comments, and trailing commas outside string literals without external deps. */
export function parseJsonc(raw) {
  const text = raw.replace(/^\uFEFF/, '');
  let noComments = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inStr) {
      noComments += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      noComments += ch;
    } else if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      if (i < text.length) noComments += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      noComments += ch;
    }
  }
  let out = '';
  inStr = false;
  esc = false;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === ',') {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j])) j++;
      if (noComments[j] !== '}' && noComments[j] !== ']') out += ch;
    } else {
      out += ch;
    }
  }
  return JSON.parse(out);
}

/** Reads only `model` and `providers` from the user's global OpenCode config, ignoring permissions/MCPs/plugins. */
function readUserModelConfig() {
  const base = process.env.XDG_CONFIG_HOME
    ? join(process.env.XDG_CONFIG_HOME, 'opencode')
    : join(homedir(), '.config', 'opencode');
  for (const name of ['opencode.jsonc', 'opencode.json']) {
    const file = join(base, name);
    if (!existsSync(file)) continue;
    try {
      const cfg = parseJsonc(readFileSync(file, 'utf8'));
      const picked = {};
      if (cfg.model) picked.model = cfg.model;
      if (cfg.providers && typeof cfg.providers === 'object') picked.providers = cfg.providers;
      return picked;
    } catch (e) {
      console.error(`warning: could not parse ${file}, skipping (${e instanceof Error ? e.message : e})`);
    }
  }
  return {};
}

function writeReviewConfig(rtDir, reviewDir) {
  const configDir = join(rtDir, 'oc-config', 'opencode');
  mkdirSync(configDir, { recursive: true, mode: 0o700 });
  const normReviewDir = reviewDir.replace(/\\/g, '/');
  const perms = [
    { action: '*', resource: '*', effect: 'deny' },
    { action: 'external_directory', resource: `${normReviewDir}/*`, effect: 'allow' },
    { action: 'read', resource: '*', effect: 'allow' },
    { action: 'glob', resource: '*', effect: 'allow' },
    { action: 'grep', resource: '*', effect: 'allow' },
  ];
  const agents = {};
  for (const [stage, turns] of Object.entries(TURNS)) {
    agents[`review-${stage}`] = {
      mode: 'primary',
      // OpenCode removes tools on the final step to request a text summary; add +1 so turns 1..maxTurns keep tools
      // and entering step maxTurns+1 reliably distinguishes exhaustion from normal completion across all providers.
      steps: stage === 'wrapUp' ? Math.max(1, turns) : turns + 1,
      // Keep the same read-only `perms` on `review-wrapUp` so the tool-schema prefix stays identical and preserves
      // the prompt cache on session resume (the wrap-up prompt already forbids tool calls, and `steps` caps execution).
      permissions: perms,
    };
  }
  const userCfg = readUserModelConfig();
  if (process.env.OPENCODE_MODEL) {
    userCfg.model = process.env.OPENCODE_MODEL;
  }
  const config = {
    $schema: 'https://opencode.ai/config.json',
    ...userCfg,
    snapshots: false,
    plugins: ['-opencode.fork-notice'],
    policies: [
      { action: 'mcp.use', resource: '*', effect: 'deny' },
      { action: 'plugin.use', resource: '*', effect: 'deny' },
      { action: 'websearch.use', resource: '*', effect: 'deny' },
      { action: 'tool.use', resource: 'browser:*', effect: 'deny' },
    ],
    agents,
  };
  writeFileSync(join(configDir, 'opencode.json'), JSON.stringify(config, null, 2), { mode: 0o600 });
  return join(rtDir, 'oc-config');
}

/** Copies saved credentials from the user's default OpenCode DB into the isolated runtime DB. */
function seedAuthDb(dbPath, isolatedEnv) {
  // Run outside the reviewed repo and disable project config so an untrusted/broken repo config cannot break export.
  const exportEnv = {
    ...process.env,
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
  };
  const exported = spawnSync('opencode', ['auth', 'export'], {
    cwd: homedir(),
    env: exportEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (exported.status !== 0) return;
  const payload = (exported.stdout ?? '').trim();
  if (!payload || payload === '{}') return;
  try {
    const parsed = JSON.parse(payload);
    if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length === 0) return;
  } catch {
    return;
  }
  spawnSync('opencode', ['auth', 'import'], {
    cwd: homedir(),
    input: payload,
    env: isolatedEnv,
    encoding: 'utf8',
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  chmodQuiet(dbPath, 0o600);
}

async function waitForServer(password, child, state) {
  const auth = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
  const deadline = Date.now() + SERVE_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (state.spawnErr) {
      throw new Error(`cannot start "opencode serve": ${state.spawnErr.message}`);
    }
    if (state.isClosed()) {
      const why = child.signalCode ? `signal ${child.signalCode}` : `code ${child.exitCode}`;
      throw new Error(`opencode serve exited early (${why}): ${state.stderr().trim()}`);
    }
    const url = state.url();
    if (url) {
      try {
        const res = await fetch(`${url}/api/info`, {
          headers: { Authorization: auth },
          signal: AbortSignal.timeout(Math.max(100, deadline - Date.now())),
        });
        if (res.ok && !state.isClosed()) return url;
      } catch {
        // not accepting requests yet
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`opencode serve did not become ready within ${SERVE_READY_TIMEOUT_MS / 1000}s: ${state.stderr().trim()}`);
}

/** Sends SIGTERM, escalates to SIGKILL after 2s, and waits for process close so SQLite handles are released. */
async function terminateChild(child, isClosed) {
  if (isClosed()) return;
  await new Promise((resolveDone) => {
    let fallbackTimer;
    const finish = () => {
      clearTimeout(killTimer);
      clearTimeout(fallbackTimer);
      resolveDone();
    };
    const killTimer = setTimeout(() => {
      if (!isClosed()) {
        try {
          child.kill('SIGKILL');
        } catch {
          // already exited
        }
      }
      fallbackTimer = setTimeout(finish, 500);
      fallbackTimer.unref?.();
    }, 2000);
    child.once('close', finish);
    try {
      child.kill('SIGTERM');
    } catch {
      finish();
    }
  });
}

export function prepareRuntimeDir(slug) {
  mkdirSync(runPaths(slug).runtime, { mode: 0o700 });
}

export async function startServer(s) {
  if (server && !server.isClosed()) return;
  const p = runPaths(s.slug);
  ensurePrivateDir(p.dir);
  ensurePrivateDir(p.runtime, { create: true });
  const xdgConfigHome = writeReviewConfig(p.runtime, p.dir);
  const dbPath = join(p.runtime, 'opencode.db');
  const password = randomBytes(16).toString('hex');
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: xdgConfigHome,
    OPENCODE_DB: dbPath,
    OPENCODE_PASSWORD: password,
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
  };
  seedAuthDb(dbPath, env);

  let srvStdout = '';
  let srvStderr = '';
  let boundUrl = '';
  let closed = false;
  // Pass --port 0 so the OS binds an ephemeral port atomically inside opencode serve (no port-pick TOCTOU).
  const child = spawn('opencode', ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
    cwd: s.worktree,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const isClosed = () => closed || child.exitCode !== null || child.signalCode !== null;
  const state = { spawnErr: null, isClosed, url: () => boundUrl, stderr: () => srvStderr };
  child.on('error', (err) => {
    state.spawnErr = err;
    closed = true;
  });
  child.once('close', () => (closed = true));
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk) => {
    if (!boundUrl) {
      srvStdout += chunk;
      const m = LISTEN_URL_RE.exec(srvStdout);
      if (m) boundUrl = m[1];
    }
  });
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk) => (srvStderr += chunk));

  const killChild = () => {
    killActiveChildrenSync();
    if (!isClosed()) {
      try {
        child.kill('SIGTERM');
      } catch {
        // already exited
      }
    }
  };
  let shuttingDown = false;
  const onSignal = (code) => () => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (server?.child === child) server = null;
    (async () => {
      try {
        await terminateActiveChildren();
      } finally {
        await terminateChild(child, isClosed);
        detach();
        process.exit(code);
      }
    })();
  };
  const handlers = [
    ['exit', killChild],
    ['SIGINT', onSignal(130)],
    ['SIGTERM', onSignal(143)],
  ];
  for (const [ev, fn] of handlers) process.on(ev, fn);
  const detach = () => {
    for (const [ev, fn] of handlers) process.off(ev, fn);
  };

  let url;
  try {
    url = await waitForServer(password, child, state);
    chmodQuiet(dbPath, 0o600);
  } catch (e) {
    detach();
    await terminateChild(child, isClosed);
    throw e;
  }
  server = { child, url, env, detach, isClosed };
}

export async function stopServer() {
  const entry = server;
  if (!entry) return;
  server = null;
  entry.detach();
  await terminateChild(entry.child, entry.isClosed);
}
