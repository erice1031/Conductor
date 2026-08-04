# ADR 0010: Durable task queries

## Status

Accepted

## Context

Conductor persisted tasks, executions, and audit events, but operators could not
retrieve that state after the process that created it exited. Direct SQLite
queries from the CLI would couple the operator interface to one development
adapter.

## Decision

Define a provider-independent task query store that supports:

- listing the newest tasks with a required limit from 1 through 200; and
- retrieving one task together with its optional execution and ordered audit
  events.

A local read-only task query agent exposes these operations as `task_list` and
`task_show` capabilities. The SQLite adapter implements the query store, and the
CLI provides `tasks [limit]` and `show <task-id>` commands with human and JSON
rendering.

## Consequences

Operators can inspect attributable results across CLI restarts without reading
the database directly. Other transactional stores can implement the same
contract. The bounded list prevents accidental unbounded reads; pagination and
workflow-oriented views remain future work.
