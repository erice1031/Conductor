# ADR 0034: Windowed independent quality evidence

## Status

Accepted

## Context

Lifetime aggregates can preserve obsolete provider behavior, while success and
latency do not measure whether output solved the workload well. Provider
self-ratings are not independent evidence.

## Decision

Provider scorecards include only executions recorded during the preceding 30
days. Quality evaluations are separate durable records tied to an evaluated
task. Each records an evaluator identity, normalized score from 0 to 1, concise
rationale, and timestamp.

A provider needs five recent executions and three independent quality
evaluations for the capability before recommendation comparison. Scorecards rank
quality first. A five-point quality advantage is material; otherwise success and
latency may distinguish providers only when quality is comparable within two
points.

The quality-evaluation store is a port for independent reviewer or benchmark
adapters. Providers do not populate their own quality score.

## Consequences

- Stale execution history ages out of routing advice.
- Recommendation evidence includes workload quality, not only operational
  reliability.
- Sparse or missing review evidence fails closed.
- The initial window is fixed at 30 days.
- Reviewer calibration, evaluator independence policies, and workload-specific
  rubrics remain future refinements.
