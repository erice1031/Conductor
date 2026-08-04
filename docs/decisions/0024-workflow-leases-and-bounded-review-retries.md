# ADR 0024: Workflow leases and bounded review retries

## Status

Accepted

## Context

A process can stop after claiming a workflow step but before recording its
outcome. Treating that step as permanently running blocks the graph, while
automatically rerunning it can duplicate effects. Reviewer execution can also
fail transiently even though review itself is read-only.

## Decision

Ready steps are claimed atomically with a worker identity and a lease expiration
time. Reconciliation is an explicit, approval-gated operator action. It marks
expired running steps failed and clears their leases; it never assumes the
underlying action did or did not complete.

Workflow attempt limits are persisted with each step. Write steps are fixed at
one attempt and cannot be automatically retried. A failed read-only step may be
retargeted to a fresh durable task while its attempt count remains below its
limit. Engineering review allows three total attempts. Only execution failure
causes another attempt; returned findings are a successful review result.

The executor uses a fixed fifteen-minute lease. Lease renewal is not included in
this decision.

## Consequences

- Interrupted workflows have an explicit, inspectable recovery path.
- Unknown write outcomes fail closed and require human diagnosis.
- Reviewer transport or process failures receive bounded retries without reusing
  a terminal failed task.
- Workflow replay resolves the current durable review attempt rather than the
  original task.
- Long-running steps need lease renewal before the fixed lease can be shortened
  safely.
