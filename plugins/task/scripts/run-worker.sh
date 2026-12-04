#!/usr/bin/env bash
# Runs one headless `claude -p` worker and writes a compact summary. Blocks until the worker ends, so
# launch it with run_in_background. The prompt comes from a file via stdin.
#
# Usage: run-worker.sh --kind implement|fix --prompt FILE --out PREFIX --session-file FILE [MODE]
#   MODE (default: fresh session, session-file cleared first)
#     --continue    resume the session saved in session-file (fresh if it is missing or empty)
#     --resume SID  resume this exact session (retry after a failure)
# Env: WORKER_MAX_TURNS (60), WORKER_MAX_BUDGET_USD (5)
# Files: PREFIX.json (raw), PREFIX.err (stderr), PREFIX.summary.json (also printed to stdout):
#   {exit_code, subtype, is_error, session_id, total_cost_usd, structured_output}
# session-file holds session_id only after a fully successful run, otherwise it is removed.
# Exit: 0 worker finished cleanly | 1 worker failed or output unusable (read the summary) | 2 usage
set -uo pipefail
die() { echo "run-worker: $*" >&2; exit 2; }
kind= prompt= out= sf= mode=fresh sid=
while [ $# -gt 0 ]; do
  case "$1" in
    --kind) kind="${2:-}"; shift 2 ;;
    --prompt) prompt="${2:-}"; shift 2 ;;
    --out) out="${2:-}"; shift 2 ;;
    --session-file) sf="${2:-}"; shift 2 ;;
    --continue) mode=continue; shift ;;
    --resume) mode=resume; sid="${2:-}"; shift 2 ;;
    *) die "unknown argument: $1" ;;
  esac
done
[ -n "$prompt" ] && [ -n "$out" ] && [ -n "$sf" ] || die "--prompt, --out and --session-file are required"
[ -s "$prompt" ] || die "prompt file missing or empty: $prompt"
command -v claude >/dev/null || die "claude not found on PATH"
command -v jq >/dev/null || die "jq not found on PATH"
case "$kind" in
  implement) status_enum='["done","escalate","blocked"]'; extra=',"escalation_items":{"type":"array","items":{"type":"string"}}' ;;
  fix) status_enum='["done","blocked"]'; extra= ;;
  *) die "--kind must be implement or fix" ;;
esac
schema='{"type":"object","required":["status","summary"],"properties":{"status":{"enum":'"$status_enum"'},"commit":{"type":"string"},"checks_passed":{"type":"boolean"},"summary":{"type":"string"},"decisions":{"type":"array","items":{"type":"string"}}'"$extra"',"blockers":{"type":"array","items":{"type":"string"}}}}'

resume=()
case "$mode" in
  continue) if [ -s "$sf" ]; then resume=(--resume "$(cat "$sf")"); fi ;;
  resume) [ -n "$sid" ] || die "--resume needs a session id"; resume=(--resume "$sid") ;;
esac
[ "$mode" = fresh ] && rm -f "$sf"

claude -p "${resume[@]}" \
  --output-format json --json-schema "$schema" \
  --max-turns "${WORKER_MAX_TURNS:-60}" --max-budget-usd "${WORKER_MAX_BUDGET_USD:-5}" \
  --permission-mode auto --permission-prompts none \
  < "$prompt" > "$out.json" 2> "$out.err"
code=$?

summary="$(jq -c --argjson code "$code" '(if type=="array" then .[-1] else . end)
  | {exit_code: $code, subtype, is_error, session_id, total_cost_usd, structured_output}' "$out.json" 2>/dev/null)"
if [ -z "$summary" ]; then
  summary="$(jq -nc --argjson code "$code" --arg err "$(tail -c 2000 "$out.err" 2>/dev/null)" \
    '{exit_code: $code, is_error: true, error: "worker output missing or not JSON", stderr_tail: $err}')"
fi
printf '%s\n' "$summary" | tee "$out.summary.json"

if printf '%s' "$summary" | jq -e '.exit_code==0 and .is_error==false and .subtype=="success"
    and (.session_id|type=="string" and .!="" and .!="null")' >/dev/null; then
  printf '%s' "$summary" | jq -r .session_id > "$sf"
  printf '%s' "$summary" | jq -e '.structured_output != null' >/dev/null && exit 0
  echo "run-worker: no structured_output in the worker result" >&2
  exit 1
fi
rm -f "$sf"
echo "run-worker: worker failed (see $out.summary.json and $out.err)" >&2
exit 1
