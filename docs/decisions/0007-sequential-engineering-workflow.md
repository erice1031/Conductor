# ADR 0007: Sequence build and review before operator disposition

- Status: accepted
- Date: 2026-08-04

## Decision

Add a provider-independent `EngineeringWorkflow` that:

1. creates a high-risk coding task;
2. obtains approval and executes the builder;
3. creates a low-risk review task linked to the builder task;
4. executes the read-only reviewer;
5. returns both durable executions and stops for an operator decision.

## Rationale

The first composite workflow should make dependencies explicit and auditable.
Reviewing only successful builder output prevents misleading or orphaned review
tasks. Keeping branch acceptance and discard outside the workflow preserves
human control over irreversible lifecycle choices.

## Consequences

- Approval denial creates no worktree and no review task.
- Builder failure creates no review task and leaves any created worktree
  available for diagnosis.
- Review failure leaves builder output intact.
- The workflow is sequential; parallel research and multi-reviewer fan-out are
  later capabilities.
