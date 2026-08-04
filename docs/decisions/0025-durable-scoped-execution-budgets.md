# ADR 0025: Durable scoped execution budgets

## Status

Accepted

## Context

Bounded retries do not prevent separate tasks or workflows from consuming an
unbounded amount of agent and provider capacity. In-memory counters lose their
evidence on restart and concurrent workers can both pass a non-atomic check.
Subscription-authenticated coding CLIs provide normalized usage only after a
call completes.

## Decision

Conductor persists budget charges for task, workflow, agent, and provider
scopes. Policy supports positive limits for execution count, normalized tokens,
and elapsed agent time. After routing and approval, one SQLite transaction
checks and reserves every applicable scope. If any scope is exhausted, the
transaction rolls back, the task fails, a denial audit event is recorded, and
the agent is not invoked.

Successful, failed, and cancelled calls settle their reservations with measured
duration and provider-reported tokens when available. Task inspection exposes
the charged scopes, limits, and consumption. Successful execution replay does
not create another reservation.

Counters are lifetime totals in this slice. Execution count is enforceable
before invocation. Token and duration totals are known only afterward, so a
single call can cross either boundary and causes subsequent calls at that scope
to be denied.

## Consequences

- Concurrent workers cannot partially reserve a multi-scope budget.
- Workflow attempts share one durable workflow allowance.
- Agent and provider capacity can be capped independently.
- Operators can explain which configured boundary allowed or denied a task.
- Time windows, reset controls, monetary estimates, and provider-side hard token
  limits remain future extensions.
