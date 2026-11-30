---
name: quality-review
description: >
  Audit a component, service, module, or directory in qumasoft-web for code-quality issues
  (duplication, dead code, god-components, naming/typing violations, i18n gaps, leaked
  subscriptions, logging left in, convention drift from AGENTS.md / .claude/rules/*.md) AND
  for outdated paradigms that should be modernized (decorator inputs/outputs, constructor DI,
  *ngIf/*ngFor, BehaviorSubject local state, FormGroup forms, missing signals), turn
  the findings into a numbered todo list, have the user confirm which items to do, then
  implement only what was confirmed and validate with the narrowest relevant build/lint.
  Use this whenever the user asks to "review this for code quality", "audit this component",
  "what can be improved here", "clean this up", "modernize this", "bring this up to current
  best practices", "find tech debt in X", or invokes `/quality-review <path>`. Prefer this over an ad-hoc one-off review whenever the user wants
  BOTH an analysis AND to potentially act on it — this skill is what turns "here's what's wrong"
  into "here's what actually got fixed, confirmed by you along the way".
allowed-tools: Read Glob Grep Edit Write Bash Agent
---

# Quality Review

A four-phase loop: **analyze → confirm → implement → validate**. The point of this skill is
that a review nobody acts on is wasted work, so every non-trivial change gets an explicit
yes/no from the user before it touches a file (Phase 2).

## Arguments & Worktree Context

`/quality-review <path>` — path to a file or directory. If no path is given, infer the target
from conversation context (a component just discussed, files in the current diff, etc.) and
confirm the target with the user before starting analysis if it's ambiguous.

If operating inside an active task worktree (root: `git rev-parse --show-toplevel`), resolve `<path>` within it
so all inspections, edits, and checks stay strictly isolated inside the worktree.

## Phase 1: Analyze

Read `AGENTS.md` and the relevant files under `.claude/rules/` (`angular.md`, `code-quality.md`,
`frontend.md`) first if you haven't already this session — they're the checklist, not
background reading. Findings that just restate a rule already documented there are still
valid; don't invent a separate taxonomy.

**Sizing the analysis:**

- Single small-to-medium file (roughly under ~800 lines): read it yourself and analyze inline.
  No need to spin up sub-agents for something you can hold in context directly.
- A directory, multiple files, or one very large file: fan out. Spawn sub-agents in parallel,
  one per natural slice — either per-file, or per concern (duplication, dead code/typing,
  i18n/logging, architecture/state-pattern conventions) if the target is one huge file. Use the
  `Explore` agent type for pure location-finding and `general-purpose` for anything that needs
  judgment about whether something is actually a problem. Give each sub-agent the specific
  files/paths to read and the specific rule file(s) to check against — don't make them guess
  what "code quality" means here.
- Merge sub-agent results yourself before building the todo list. Dedupe overlapping findings
  (two sub-agents flagging the same duplicated block from different angles is common — collapse
  it to one item).

**What counts as a finding** — concrete and fixable, not vague:

- Duplication: near-identical logic/markup repeated instead of extracted (cite both locations).
- Dead code: unused params/vars/branches, `_id: any` prefixed variables that are just unused.
- God-component / misplaced responsibility: one class doing analysis + I/O + mapping + view
  logic that could be a service or split component — only flag this if it's genuinely large
  enough that splitting would actually help, not every component with >100 lines.
- Readability/organization: methods past ~40 lines or 3 nesting levels, nested ternaries,
  repeated inline predicates instead of a named helper, a file's own guard/helper bypassed by
  re-inlined checks, magic string keys/numbers, banner-comment "sections" inside one class,
  mixed signal + BehaviorSubject local state in the same component. These count as findings
  even when behaviour is correct — see `.claude/rules/code-quality.md` (Method size & nesting,
  Class organization) and `angular.md` (one state paradigm per component).
- Rule violations: anything in AGENTS.md / `.claude/rules/*.md` — ObjectID equality, raw i18n
  strings, `any`/implicit-any, debug `console.log` left in, un-torn-down subscriptions, legacy
  form/state patterns used in new code where the target pattern is documented.
- Outdated paradigms (modernization): code still using patterns the project has moved past.
  The checklist is the Canonical + Target sections of `.claude/rules/angular.md` — do not
  invent a separate list here. Typical hits: `@Input()`/`@Output()`/`@ViewChild()` instead of
  signal APIs, constructor DI instead of `inject()`, `*ngIf`/`*ngFor` instead of `@if`/`@for`,
  `NgClass`/`NgStyle` instead of class/style bindings, local `BehaviorSubject`/`Subject` state
  instead of `signal()`/`computed()`, hand-rolled `FormGroup` forms instead of
  `@quma-front-forms` (Signal Forms), `@Injectable({providedIn: 'root'})` instead of
  `@Service`, redundant `changeDetection: OnPush`, `AfterViewInit` DOM work instead of
  `afterNextRender`. For the correct replacement API details, consult
  `.claude/references/angular/` (signals, linkedSignal, resource, signal
  forms). Modernization findings are per-component and all-or-nothing: converting one field to
  a signal while sibling fields stay subjects violates the "one state paradigm per component"
  rule — scope the finding to the whole component's local state and rate the effort honestly
  (usually `medium`/`large`).
- Skip: subjective style preferences, anything that would require a much larger refactor than
  the user asked to review, and anything already covered by a lint rule that presumably already
  ran (check `.claude/rules/code-quality.md` — most of these rules exist _because_ nothing lints
  them). For modernization specifically: legacy patterns _outside_ the reviewed target (e.g. an
  inherited `base-components/*` class) are out of scope — mention them in one line, don't turn
  the review into a codebase-wide migration.

Each finding needs: file path, line number(s), one-sentence summary, why it matters, and a
concrete suggested fix. Rate effort as `small` (a few lines, one file), `medium` (one file,
structural), or `large` (multiple files, or needs a new helper/service).

## Phase 2: Present and confirm

First, show the user the full numbered list in one message (file:line, summary, effort) so they
have the whole picture before committing to anything.

Then ask the user to confirm which items they want implemented:

- The user can select specific items (e.g. `1, 3-5`), confirm all (`all`), or provide steering
  (e.g. "do 1 and 2, but use helper X instead").
- Anything not confirmed is treated as skipped.
- Record the outcome for every item (confirmed/skipped) — you'll need this for the summary at the end.
- Never implement anything the user hasn't explicitly confirmed, and never skip the confirmation step.

## Phase 3: Implement

Track confirmed items in the conversation so progress is visible:

- Small/medium confirmed items: implement directly with `Edit`, in the main conversation.
- Large confirmed items, or several independent confirmed items that don't touch the same
  files: consider delegating to sub-agents so they can proceed in parallel — but only when the
  fix is genuinely independent. Two fixes touching the same file should not run as concurrent
  sub-agents (race to edit the same file). Give each delegated sub-agent the specific finding,
  the file(s), the confirmed approach (including any user modification), and a pointer to the
  relevant rule file so it doesn't reinvent conventions. Angular modernization items
  (signals conversion, Signal Forms, control flow) go to a `general-purpose` agent — it picks up
  `.claude/rules/angular.md` itself when it reads the frontend files.
- After sub-agent edits land, skim the diff yourself — an agent's summary of what it did is not
  a substitute for checking the actual change, same as any other delegated work.

## Phase 4: Validate

Run the narrowest relevant check for what changed, per `AGENTS.md`'s validation guidance —
typically `npx nx build <project> --configuration local --no-cloud` for the affected app, plus
`npx nx lint <project>` if you touched enough code that lint drift is plausible. Use
`npx nx show project <name>` if you're unsure which project owns the changed path. If
validation fails, fix the regression before declaring done — don't hand back a broken build with
a note that "tests weren't run".

## Wrap-up

Summarize in one short pass: what was fixed, what was skipped and why (if the user gave a
reason), and the validation result. Leave changes unstaged unless the user explicitly asked for
a commit — this repo's rules require an explicit request before `git add`/`git commit`.
