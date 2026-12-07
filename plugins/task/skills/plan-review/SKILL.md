---
name: plan-review
description: >
  Conduct a critical feasibility and consistency audit of an implementation plan in qumasoft-web.
  Use when verifying draft plans before implementation or invoked via `/plan-review plan=<path> target=<path>`.
allowed-tools: Read Glob Grep Bash Write
---

# Plan Review

Conduct a critical feasibility and consistency audit of a draft implementation plan against the actual codebase.

## Arguments & Invocation

- Plan path: `plan=<path>` (e.g. `.claude/plans/<slug>.md`). Defaults to `.claude/plans/<slug>.md`.
- Optional target output file: `target=<path>` (e.g. `target=.claude/reviews/<slug>-plan-review.json` or `target=.claude/reviews/plan-review.json`).
- If `target` is omitted: display the audit verdict and findings directly in the conversation.

## Audit Dimensions:

1. **Grounding & Reality Check**:
   - Do the files, classes, methods, and interfaces referenced in each step actually exist?
   - Are file paths exact and correct?
2. **Step Independence, Sizing & Ordering**:
   - Are steps in the correct dependency order (e.g. types/backend before consuming UI)?
   - Can the project compile (`nx build`) after each step, or are steps leaving broken intermediate states?
   - Are any steps monolithic ("kitchen-sink") or excessively microscopic?
3. **Systemic & Functional Consistency**:
   - Target Architecture: Does the plan follow modern project conventions (Signals, modern DTOs) or does it copy outdated legacy anti-patterns?
   - Behavioral Symmetry: Are validations, domain statuses (e.g. 'inProgress' vs 'finalized'), and permissions symmetric with adjacent features?
   - Ambient Context & Lifecycle: Does the plan account for system modes (`readonly`, permissions, transactions) and proper state cleanup/teardown?
4. **Blind Spots & Omissions**:
   - Are any necessary DI providers, exports, routes, or DTO contract updates missing from the steps?

## Output Requirements:

- **When `target=<path>` is provided**: Save your audit findings directly to that file on disk using your file writing tool as valid JSON matching the schema below.
- **When `target` is omitted**: Present the audit summary and structured findings directly in the conversation for the developer.

```json
{
  "summary": "<1-2 sentence overall verdict>",
  "has_critical_issues": true | false,
  "findings": [
    {
      "severity": "CRITICAL" | "MINOR",
      "step_number": <number or null if general>,
      "category": "grounding" | "order" | "consistency" | "blind_spot" | "scope",
      "issue": "<concise description of what is wrong or missing>",
      "recommendation": "<concrete fix to apply>"
    }
  ],
  "scope_recommendation": {
    "too_large": true | false,
    "suggested_split": ["<sub-task 1>", "<sub-task 2>"] // if too_large is true
  }
}
```
