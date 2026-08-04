# ADR 0002: Use SQLite for durable local development state

- Status: accepted
- Date: 2026-08-04

## Decision

Use the Node.js built-in SQLite interface for the first durable task, execution,
and audit store. Keep persistence behind `TaskStore`, `ExecutionStore`, and
`AuditStore` contracts.

## Rationale

SQLite makes the first single-host workflow durable without introducing a
database service. The adapter exercises migration and restart behavior while the
contracts preserve a direct path to PostgreSQL when concurrent workers require
stronger coordination.

## Consequences

- Runtime state lives in the ignored `brain/conductor.sqlite` file.
- Write-heavy distributed execution is explicitly out of scope.
- The PostgreSQL adapter must preserve lifecycle and audit semantics.
- Database outputs are JSON encoded at the adapter boundary.
