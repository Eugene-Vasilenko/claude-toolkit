# Review Architecture

Review code changes focusing on **Architecture, Invariants & Solution Altitude**.

## Arguments & Output

Follow the output contract below for arguments (`base`, `scope`), the output format, and the rules. Clean result token: `NO_ARCHITECTURE_ISSUES`.

Here, `Evidence` means: structural risk, boundary or contract broken. Before flagging a structural pattern (e.g. a circular import between modules, a service calling another feature's service), grep for existing uses; with 2+ precedents it is project convention, not a defect of this PR.

## Mental Checklist:

- **Separation of Concerns & Layering**:
  - Do modules, classes, or layers leak internal abstractions or cross architectural boundaries improperly?
  - Is business logic placed in the domain/service layer rather than in UI, request handlers, or glue code?
- **Generalization**:
  - Does it introduce special-case branches (e.g. `if (caller == "xyz")`) instead of generalizing the abstraction?
- **Domain Invariants & Contracts**:
  - Are public APIs, data contracts, database schemas, or state transitions preserved without breaking backward compatibility?
  - Are domain entity invariants safely maintained across all mutation paths?
  - When schemas or shared models are touched, are the derived artifacts (migrations, generated code, API docs) updated with them?
- **Error Architecture**:
  - Is error handling aligned with the project's established approach (error types, structured error responses), or does it invent an ad-hoc one?
