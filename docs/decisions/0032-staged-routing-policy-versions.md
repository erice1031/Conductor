# ADR 0032: Staged routing policy versions

## Status

Accepted

## Context

An evidence-backed recommendation still needs an operator decision and an
inspectable policy artifact. Applying a recommendation directly from the
dashboard would let historical metrics silently change execution behavior.

## Decision

Mission Control can stage a routing candidate through the durable two-phase
control protocol. The target binds one capability, provider, and agent. Both
proposal and confirmation require that target to remain the current
evidence-backed candidate.

Confirmation creates the next numbered routing policy version and snapshots the
provider scorecards, requester, source action, and creation time. The initial
configured policy is version 1, so the first staged version is 2. A staged
version is inactive and cannot change configuration, route a task, or affect a
running process.

The configured `routing.policyVersion` is passed into the deterministic router
and remains the version recorded in routing audit events. Activation and
rollback are separate future actions with their own approval boundary.

## Consequences

- Candidate acceptance is explicit, expiring, exact, and durable.
- Evidence is rechecked at confirmation rather than trusted from a stale page.
- A staged proposal is reviewable without affecting execution.
- Version numbers are allocated transactionally.
- Activation, rollback, and configuration publication remain intentionally
  unavailable.
