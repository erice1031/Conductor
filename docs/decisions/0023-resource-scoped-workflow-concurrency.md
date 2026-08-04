# ADR 0023: Serialize writes with resource-scoped workflow access

## Status

Accepted

## Context

A dependency graph alone does not make concurrent execution safe. Independent
steps may still touch the same repository, database, or external resource.
Allowing all ready steps to run together could overlap writes or let a stream of
new reads indefinitely delay a waiting writer.

## Decision

Every workflow step has:

- an access mode: `read` or `write`; and
- a stable concurrency key naming the protected resource.

Access defaults to `write` and the key defaults to `default`, preserving
serialization when a workflow author omits declarations.

Within one durable scheduler:

- compatible reads sharing a key may become ready together;
- a write cannot become ready while any ready or running access holds its key;
- reads cannot become ready while a writer holds the key; and
- after a dependency-ready writer is blocked, later reads with the same key
  cannot bypass it.

Scheduling runs under a SQLite `BEGIN IMMEDIATE` transaction. `WorkflowExecutor`
runs a bounded wave of ready steps with `Promise.allSettled`, waits for every
outcome, persists each terminal step state, and then schedules the next wave.

## Consequences

- Read-only research and review work can execute concurrently.
- Writes to the same declared resource are serialized.
- Different resources can progress independently.
- Failures are observed only after every started step in the wave records its
  outcome.
- This is a single-scheduler guarantee. Multi-process ownership, leases, and
  stale-running reconciliation remain future work.
