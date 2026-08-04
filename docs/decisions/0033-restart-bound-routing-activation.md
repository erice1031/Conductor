# ADR 0033: Restart-bound routing activation

## Status

Accepted

## Context

A staged policy has no effect until activated. Hot-swapping routing inside a
running process would make concurrent tasks observe different policy state and
would complicate audit attribution. Activation and rollback also need to remain
distinct from candidate staging.

## Decision

Mission Control provides separate exact-confirmation actions to activate a
staged version or roll back an active version. Activation marks an older active
overlay for the same capability as superseded. Rollback marks the selected
active overlay rolled back and falls back to configured rules.

The CLI reads active overlays once during startup. It validates every referenced
agent against the registered agent set, overlays active capability rules on the
configured baseline, and gives the deterministic router a composite version
containing the configured version and active database versions. An unavailable
agent fails startup closed.

Running processes never reload routing state. Activation and rollback affect
only future process starts.

## Consequences

- Every behavioral change has a staged, activated, and auditable lifecycle.
- Exact confirmation is required independently for staging, activation, and
  rollback.
- In-flight work keeps one stable routing policy.
- Restart is required for activation or rollback to take effect.
- Rollback returns to configuration rather than silently selecting an older
  historical overlay.
