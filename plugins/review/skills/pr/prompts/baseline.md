# Review Baseline Warm-up

Arguments `base`, `scope`, `spec`, `diff` (heaviest files first), `files` (table of changed files and `diff` ranges to read), and optionally `part=<i>/<n>` are defined in the output contract below. With `part`, you read part `i` only: do not read other parts' diffs, and open their files only to follow a direct caller or contract.

Batch independent Read and Glob calls in parallel within each turn: every extra sequential turn re-caches the growing context and slows down warm-up. Skip any instruction file that does not exist.

1. In your first turn, call in parallel:
   - `Read` `files` (its `READ:` line lists the `diff` ranges to read next),
   - `Read` `spec`, if given (the ticket and PR description are the requirements),
   - `Read` root `CLAUDE.md` and `AGENTS.md`, plus `Glob` for `.claude/rules/*.md` (project instructions are not loaded for you).
2. In the next turn, call in parallel:
   - one `Read` per `offset=N limit=M` range from the `READ:` line of `files` (do not merge ranges: one Read returns at most 25,000 tokens),
   - any `.claude/rules/*.md` files found by `Glob` and any `CLAUDE.md` files in the directories of the changed files (they are the rules the code is reviewed against).
   The rest of the files in `files` are the lighter ones: skim them by name and open one with `Read` (`offset`/`limit` from the table) only when it matters for what you read.
3. Open primary modified source files and direct callers/callees when the diff hunks alone lack context to understand them.

Do not suggest refactorings, improvements, or review comments during this step. Your objective is a clear mental model of what changed and why; the review passes forked from this session reuse it, so do not skip files within the lines you are told to read.

## Output

- A concise 2-sentence summary of the changes.
- If `spec` was given: note any place where the ticket and PR text disagree or are vague, then list the explicit, checkable requirements `R1..Rn` (at most 15, one per line: what is required and where in the code it should live, even if the diff does not touch that place). Forked passes refer to them by number. With `part`, number them strictly in the order they appear in `spec`, one per explicit requirement, so every part numbers them alike.
- If you did not read everything: one line with how many changed files you read in full and the areas left unread.
- With `part`, a final block `Interfaces:` (at most 10 lines): the public symbols, API or event contracts, schemas, config keys and shared types that this part changes or relies on from files outside it, each with `file:line`. The consolidator uses it to check contracts across parts.
