# Decisions: principle, escalation and entry templates

Shared by `task:implement` and `task:review-fix`.

## Outcome first
Prefer final outcome quality, then effort. Never pick a shortcut just because it is smaller to implement.
Workers do not see the skills: pass this principle on in every brief.

## Escalate or decide
Escalate to the caller only for critical product, contract or scope decisions that
`.claude/deliver/solution.md` (including `## Decisions`) does not cover. Never retry an unanswered
critical ambiguity as a technical failure.

- Must escalate: accepting a security or data-loss risk; breaking a public API, DB schema or external
  contract beyond the solution; changing user-facing scope or UX beyond the solution.
- Decide autonomously: internal design and structure, error handling, simplicity/performance trade-offs,
  non-breaking edge-case defaults consistent with the solution.

Collect all escalations of a pass into one report so the user answers them in one round.

## Entries in `## Decisions` of `.claude/deliver/solution.md`

Implementation:
```markdown
### <Short Decision Title> (Implementation)
- **Context**: <situation>
- **Decision**: <choice made>
- **Rationale**: <why>
```

Review iteration:
```markdown
### <Short Decision Title> (Review Iteration <i>)
- **Context**: <file:line and plain-language situation>
- **Options considered**: <A vs B>
- **Decision**: <chosen option>
- **Rationale**: <why this produces the better outcome>
```

Rejected review finding (include concrete code evidence):
```markdown
### Rejected Review Finding: <title> (Review Iteration <i>)
- **Finding**: <what the reviewer claimed>
- **Evidence**: <file:line and the code that contradicts it>
- **Rationale**: <why it is rejected>
```
