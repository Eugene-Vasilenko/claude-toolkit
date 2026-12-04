# Resuming after an escalation (`resume_report=true`)

The caller passes `resume_report=true` after the user answered a `status: escalate` return. Apply these overrides to the main loop.

## Step 1: skip the review

If `i == start_iteration` and `<TMP_DIR>/review-iter-<i>.md` already exists, do not re-run `forked-review.mjs` (`HEAD` is unchanged). Resume at Step 2.2 using the saved `<TMP_DIR>/review-iter-<i>.md`, `settled_escalations` (if passed), and the updated `## Decisions` in `.claude/deliver/solution.md`.

If `affected_angles` was not passed, omit `--angles` in later iterations so `forked-review.mjs` runs a full auto-angle review.

## Step 2.3: settled decisions

On the pass where `i == start_iteration`, do not skip or re-escalate `[DECISION]` items the user newly answered (`settled_escalations` in `## Decisions`). Check each settled choice against `HEAD`; if it requires code changes not yet in `HEAD`, add them to the actionable fix list for Step 4.

## Step 3 and Step 4: escalation at `i == 5`

If `resume_report=true` and `i == 5` while verified findings remain:

1. Run Step 4 once to apply the user's settled decision and any remaining verified findings from `<TMP_DIR>/review-iter-5.md`. Verify the commit and repo checks.
2. Stop; never start iteration 6. Return `status: max_iterations` with a note in `remaining_findings` that the iteration-5 escalation fixes were committed (`<sha>`) and passed repo checks but have not been re-reviewed.
