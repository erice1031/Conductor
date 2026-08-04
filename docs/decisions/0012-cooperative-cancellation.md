# ADR 0012: Cooperative task cancellation

## Status

Accepted

## Context

Operators need to stop queued work and express intent to stop active work. Blind
status updates can lose a cancellation racing with routing, approval, or agent
startup. The current Codex CLI adapter does not yet expose a durable
cross-process abort handle, so claiming immediate termination would be unsafe.

## Decision

Add atomic compare-and-set task transitions and a `cancellation_requested`
state.

- Pending tasks transition directly to `cancelled`.
- Planning, approval, and running tasks transition to `cancellation_requested`.
- Succeeded and failed tasks reject cancellation.
- Repeated cancellation of cancelled or requested work is idempotent.
- Execution checks every lifecycle transition and cannot overwrite a
  cancellation request.
- When an active agent returns after cancellation, Conductor persists any
  execution evidence, marks the task cancelled, and audits that effects may have
  occurred.

Expose this operation as `conductor cancel <task-id>`. The cancellation event is
written to the target task's audit trail instead of creating a second task.

## Consequences

Queued work can be stopped reliably and concurrent cancellation intent is
durable. Active Codex processes are not forcibly terminated in this milestone.
Hard interruption will require provider-specific abort handles, process identity
persistence, and recovery rules.
