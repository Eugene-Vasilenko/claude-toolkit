/**
 * Backend adapter for headless OpenCode V2 (`opencode run --format json` against an ephemeral `opencode serve`).
 * Server isolation, config generation, and credential seeding live in `./opencode-server.mjs`.
 */
import { checkMinVersion, createCoverageTracker, exec, parseJsonLines } from './common.mjs';
import { getServer, prepareRuntimeDir, startServer, stopServer } from './opencode-server.mjs';

const MIN_OPENCODE = [2, 0, 0];
const DENIAL_RE = /permission denied|blocked by .*policy/i;
// OpenCode V2's final-step tool-less summary request omits a user turn, which Gemini/Vertex rejects with 400.
const STEP_LIMIT_ERROR_RE = /requests ending with a model turn are not supported/i;

export default {
  name: 'opencode',
  costIncludesBase: false,

  check() {
    checkMinVersion('opencode', MIN_OPENCODE, 'OpenCode V2');
  },

  prepare: prepareRuntimeDir,
  setup: startServer,
  teardown: stopServer,

  async run({ prompt, cwd, mode, sessionId, stage = 'angle', onLine }) {
    const server = getServer();
    if (!server || server.isClosed()) {
      return { code: null, stdout: '', stderr: 'opencode server is not running' };
    }
    const args = [
      'run',
      '--server',
      server.url,
      '--agent',
      `review-${stage}`,
      '--format',
      'json',
      '--archived',
      '--auto',
    ];
    if (mode === 'fork') {
      args.push('--session', sessionId, '--fork');
    } else if (mode === 'resume') {
      args.push('--session', sessionId);
    }
    return exec('opencode', args, { cwd, env: server.env, stdin: prompt, onLine });
  },

  parseResult(stdout, { maxTurns } = {}) {
    let session;
    let turns = 0;
    let cost = 0;
    let cacheRead = 0;
    let totalInput = 0;
    let isError = false;
    let errorType = '';
    let errorText = '';
    let lastMsgId = null;
    let lastFinishReason = '';
    const denials = [];
    const textsByMsg = new Map();

    for (const e of parseJsonLines(stdout)) {
      if (e.sessionID) session = e.sessionID;
      if (e.part?.messageID != null) lastMsgId = e.part.messageID;

      if (e.type === 'step_finish') {
        turns++;
        lastFinishReason = String(e.part?.reason ?? '');
        cost += Number(e.part?.cost ?? 0);
        const t = e.part?.tokens ?? {};
        const r = Number(t.cache?.read ?? 0);
        const w = Number(t.cache?.write ?? 0);
        const inp = Number(t.input ?? 0);
        cacheRead += r;
        totalInput += inp + r + w;
      } else if (e.type === 'text' && e.part?.text != null) {
        const msgId = e.part.messageID ?? '';
        textsByMsg.set(msgId, (textsByMsg.get(msgId) ?? '') + e.part.text);
      } else if (e.type === 'tool_use') {
        const st = e.part?.state;
        if (st?.status === 'error' && DENIAL_RE.test(String(st.error ?? ''))) {
          denials.push({ tool: e.part.tool, input: st.input, error: st.error });
        }
      } else if (e.type === 'error') {
        isError = true;
        errorType = String(e.error?.type ?? '');
        errorText = String(e.error?.message ?? JSON.stringify(e.error ?? 'unknown error'));
      }
    }

    // Only accept text from the final message when the last step finished cleanly within the step budget.
    const finalText = lastMsgId !== null ? String(textsByMsg.get(lastMsgId) ?? '') : '';
    const text = isError ? errorText : finalText;
    const limit = maxTurns || 0;
    const exceeded = limit > 0 && turns > limit;
    const finishedCleanly = Boolean(lastFinishReason) && lastFinishReason !== 'tool-calls';
    const ok = !isError && finishedCleanly && !exceeded && Boolean(finalText.trim());
    const stepLimitErr = isError && (STEP_LIMIT_ERROR_RE.test(errorText) || errorType === 'provider.invalid-request');
    const hitStepLimit = limit > 0 && turns >= limit && Boolean(session) && (exceeded || stepLimitErr || (!isError && !ok));
    const subtype = ok ? 'success' : hitStepLimit ? 'error_max_turns' : 'error';

    return {
      turns,
      cache: totalInput ? Math.round((100 * cacheRead) / totalInput) : 0,
      text,
      ok,
      isError: subtype === 'error',
      denials,
      subtype,
      session,
      cost,
    };
  },

  parseProgress(line) {
    try {
      const e = JSON.parse(line);
      if (e.type === 'text' && e.part?.text) {
        return [e.part.text];
      }
      if (e.type === 'tool_use' && e.part?.tool) {
        const i = e.part.state?.input ?? {};
        const target = String(i.path ?? i.pattern ?? i.command ?? '');
        return [`▸ ${e.part.tool} ${target.slice(0, 140)}`];
      }
      return [];
    } catch {
      return [];
    }
  },

  parseCoverage(stdout, diff = {}) {
    const tracker = createCoverageTracker(diff);
    for (const e of parseJsonLines(stdout)) {
      if (e.type !== 'tool_use') continue;
      const part = e.part ?? {};
      const st = part.state ?? {};
      const input = st.input ?? {};
      if (st.status === 'error') continue;
      const flagTrunc = st.metadata?.metadata?.truncated === true || st.metadata?.truncated === true;
      if (part.tool === 'read') {
        const range = /^Read file .+, lines (\d+)-(\d+)/.exec(String(st.output ?? ''));
        const start = range ? Number(range[1]) : input.offset;
        const got = range ? Number(range[2]) - Number(range[1]) + 1 : null;
        tracker.recordRead(input.path, start, got ?? input.limit);
        // OpenCode sets `truncated: true` whenever more lines exist past the requested window; only count true
        // truncation (unbounded read that hit the cap, or a windowed read cut short by the byte limit).
        const reqLimit = Number(input.limit);
        if (flagTrunc && (!reqLimit || (got !== null && got < reqLimit))) {
          tracker.recordTruncated();
        }
      } else {
        if (part.tool === 'grep') tracker.recordGrep();
        if (flagTrunc) tracker.recordTruncated();
      }
    }
    return tracker.finish();
  },
};
