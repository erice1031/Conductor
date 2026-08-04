# ADR 0031: Advisory provider scorecards

## Status

Accepted

## Context

Execution metrics can reveal meaningful provider differences, but small samples
and workload variation make automatic routing changes unsafe. A learning router
must not silently replace the deterministic, versioned routing policy.

## Decision

Conductor aggregates durable execution metrics by provider and capability into
scorecards containing outcomes, success rate, average latency, token use,
estimated cost coverage, participating agents, and the latest observation.

Recommendation generation is deterministic and advisory. A capability needs at
least two providers with five recorded executions each. A provider becomes a
candidate only with at least a ten-point success-rate advantage, or comparable
success within two points and at least twenty percent lower average latency.
Otherwise the result is insufficient evidence or no change.

Mission Control exposes scorecards and recommendations through authenticated
read endpoints. Recommendations cannot alter configuration, route an active
task, or update a policy version.

## Consequences

- Operators can inspect the evidence behind every candidate.
- Sparse evidence fails closed to insufficient evidence.
- Existing routing remains deterministic and unchanged.
- Historical aggregates currently have no time window or workload-quality
  adjustment.
- Applying a candidate requires a later exact-approval workflow that creates a
  new policy version.
