# ADR 0022: Persist workflow graphs before execution

## Status

Accepted

## Context

The engineering workflow previously created its review task only after the
builder succeeded. The dependency existed in control flow but not as durable
state, so an operator could not inspect the whole workflow or distinguish a
blocked step from a step that had never been created.

## Decision

Add provider-independent workflow graph, step, status, and store contracts.
Persist workflows, steps, and dependency edges in SQLite before executing the
first step.

Workflow creation validates:

- at least one step;
- unique safe step keys;
- one task per step;
- known dependencies;
- no self-dependencies; and
- an acyclic graph.

Scheduling transactionally changes only `pending` steps whose prerequisites all
have status `succeeded` to `ready`. Step execution explicitly advances
`ready -> running -> succeeded|failed`, and aggregate workflow status is derived
from durable step status.

The existing build-review workflow uses this graph when a workflow store is
provided. Its idempotency key binds the same tasks and graph on replay.

## Consequences

- The complete build-review dependency is inspectable before execution.
- Independent root steps can become ready together.
- A downstream step cannot become ready after only some prerequisites succeed.
- Completed workflow replay reuses durable task executions and does not rerun
  agents.
- In-flight crash recovery is not yet claimed; leases and reconciliation remain
  a later Milestone 4 slice.
