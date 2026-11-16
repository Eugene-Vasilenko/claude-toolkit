# Review Part Consolidate

You run in a fork of this part's baseline session: you know this part's diff (`part=<i>/<n>`). Arguments: `base`, `scope`, `part=<i>/<n>`, `reports=<path>` (the angle reports for this part only, each under `===== <angle> (<status>)`) and optionally `spec=<path>`. Format and rules: the output contract below. Your final message is the verified summary for this part, nothing else.

Your job is to verify, deduplicate, and filter this part's findings while its diff is warm in context, so the final cross-part consolidator receives clean, verified findings instead of raw angle noise.

1. **Read** the reports file (and the spec if given). Note any `FAILED` or `(partial)` angles and their `Not reviewed` lines.
2. **Deduplicate by root cause** within this part. Keep the highest severity any angle gave and list all reporting angles in brackets (e.g. `[architecture, correctness]`).
3. **Verify every BLOCKER and WARNING yourself.** Read the cited file around `file:line` (a diff hunk or grep snippet hides surrounding guards, callers, and types), follow the `Repro`, and confirm the defect happens in the current code. Mark a finding `(verified)` only after reading the actual code. Not reproducible = drop. Could not check within your turn budget = keep, marked `(unverified)`; never drop a finding only because you ran out of turns.
4. **Check against the spec** (if given): move risks that follow from a requested behavior to Product Decisions (keeping security/data-loss severity); keep implementation flaws as defects; confirm any `contradicts` quote yourself.
5. **Drop** findings that:
   - lack a verified `file:line` or hedge ("probably", "likely", "any future caller…"); a verified code-trace `Repro` counts;
   - propose band-aids that hide a wrong value instead of fixing its source (a guard against a verified crash/data loss stays, with the source fix as preferred `Fix`);
   - propose legacy patterns or contradict project conventions (`CLAUDE.md`, `AGENTS.md`, rules);
   - are pedantic nits with no effect on architecture, correctness, security, or maintainability;
   - flag a style/structure pattern (`architecture`, `reuse`, `hygiene`) that already has 2+ precedents in the repo (check with grep): at most Deferred. `security` and `correctness` findings keep their severity regardless of precedents.
6. **Separate scope.** In-scope defects (`Introduced by PR: yes`, verified against this part's diff) → Actionable Checklist. Pre-existing/systemic issues → Deferred Project Tech Debt (except a `security`/`correctness` defect whose new path the PR opens). Design-driven risks → Product Decisions.
7. **Requirements** (only if this part's baseline numbered `R1..Rn`): union this part's angles' `Requirements checked`. For any requirement relevant to this part's diff that no angle checked, verify it yourself (open the code it names; one or two Read/Grep calls) and mark it `ok` or `violated (see item)` (a violation is a finding: run steps 3–6 on it). Mark requirements outside this part's scope `not in this part`, and any relevant requirement still unverified `not checked` (never `ok`).
8. **Output** (using the output contract format, without global IDs — the final consolidator assigns `B/W/N/D/T` IDs):
   - `### Requirements:` (only if the baseline numbered `R1..Rn`): table `Rn | requirement | ok / violated (see item) / not in this part` (or `not checked` if still unverified), including the short requirement text so the final consolidator can match rows if part baselines numbered `spec` differently,
   - Actionable Checklist (each item marked `(verified)` or `(unverified)` with full fields: `Problem`, `Evidence`, `Repro`, `Introduced by PR`, `Spec`, `Fix`),
   - Product Decisions,
   - Deferred Project Tech Debt,
   - `### Dropped Findings:` (one line per dropped finding with reason),
   - `### Angle Coverage:` (failed/partial angles and per-angle `Not reviewed (in focus)`).
