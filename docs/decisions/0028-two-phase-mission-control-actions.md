# ADR 0028: Two-phase Mission Control actions

## Status

Accepted

## Context

Adding mutations to Mission Control makes an accidental click materially
different from a read. Workflow pause must not abandon running steps, and task
cancellation cannot claim to undo effects from in-flight agents. Treating bearer
authentication alone as confirmation would provide no protection against an
operator interface mistake.

## Decision

Mission Control actions use two durable phases. Proposal binds an action type,
target ID, requester, human-readable summary, confirmation SHA-256 digest, and
five-minute expiry. It performs no target mutation. Confirmation must provide
the exact generated phrase. SQLite rechecks proposal state and expiry, applies
the target transition, and marks the proposal confirmed in one immediate
transaction.

Supported actions are:

- `task_cancel`: immediately cancels pending work or requests cooperative
  cancellation for any other non-terminal task;
- `workflow_pause`: changes a pending or running workflow to paused, returns
  unclaimed ready steps to pending, and lets running steps drain;
- `workflow_resume`: restores a paused workflow to running so dependency
  scheduling can continue.

The dashboard requires the operator to type the confirmation phrase. API bodies
must be JSON and are limited to 8192 bytes. Existing bearer authentication and
loopback restrictions remain mandatory.

## Consequences

- One request or one click cannot mutate operational state.
- Confirmation is bound to one exact action and target and expires quickly.
- Running effects are never described as rolled back.
- Paused workflows survive restart because pause state is durable.
- Retry and safe replay remain separate actions requiring additional idempotency
  and effect-safety rules.
