# ADR 0011: Durable task idempotency

## Status

Accepted

## Context

CLI and automation clients may retry when a response is interrupted or its
outcome is uncertain. Creating a second task can duplicate model work,
approvals, workspace mutations, and cost. Deduplicating only the task row is
insufficient if the reused task is executed again.

## Decision

Allow callers to attach a stable idempotency key to task creation. Task stores
return whether they created or reused the task. SQLite persists the key behind a
unique partial index, and matching requires the goal, capability, risk, and
metadata to remain identical.

Execution is state-aware:

- a pending task may execute;
- a succeeded task returns its durable execution result;
- planning, approval, running, failed, and cancelled tasks reject implicit
  execution.

The CLI exposes `--idempotency-key`. Composite engineering workflows derive
separate `:build` and `:review` keys. Reuse decisions are added to the audit
trail.

## Consequences

Successful retries across process restarts do not repeat agent execution or
approval. Conflicting payloads fail visibly. Explicit recovery and retry
policies for interrupted or failed tasks remain separate future work.
