# ADR 0029: Effect-safe retry and evidence replay

## Status

Accepted

## Context

A retry can repeat external effects, while a replay can be mistaken for a new
execution. Mission Control must let an operator recover work without turning a
dashboard action into an implicit agent invocation or claiming that an earlier
effect was safely repeated.

## Decision

Mission Control defines retry and replay as separate two-phase actions.

`task_retry` is allowed only when the source task is failed or cancelled and its
metadata explicitly contains `retrySafe: true`. Confirmation clones the original
goal, capability, risk, and metadata into a fresh pending task. The new task
records its immediate source, retry root, and attempt number. The action returns
the new task ID and both tasks receive audit events. The confirmation
transaction does not invoke an agent.

`task_replay` is allowed only when the source task succeeded and has a durable
execution record. Confirmation preserves that record and adds an audit event
stating that its stored result was replayed with `agentInvoked: false`. It does
not create a new task or repeat the original execution.

Both actions retain the exact-confirmation phrase, requester identity, expiry,
and transactional guarantees established for other Mission Control controls.

## Consequences

- Retry eligibility fails closed unless effect safety is declared explicitly.
- Every retry is new work with inspectable lineage and independent lifecycle.
- Replay communicates existing evidence without consuming execution budget or
  repeating effects.
- A queued retry still requires the normal worker or CLI execution path.
- Incorrect `retrySafe` classification remains a policy risk and must be kept
  limited to known read-only capabilities.
