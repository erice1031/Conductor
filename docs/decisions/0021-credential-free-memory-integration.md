# ADR 0021: Keep memory evaluation independent from coding subscriptions

## Status

Accepted

## Context

Codex CLI and Claude Code can authenticate through user subscriptions. Those
sessions are coding-agent interfaces; they do not expose embedding APIs to
PostgreSQL or GBrain. Treating a coding subscription as an API credential would
create a false and brittle dependency.

GBrain is locally healthy but its configured hybrid embedding provider has no
credential. Conductor still needs to verify both live integration boundaries.

## Decision

Provide two explicitly limited, credential-free benchmark adapters:

- PostgreSQL/pgvector with a deterministic 128-dimensional feature-hash
  embedding; and
- GBrain capture plus full-text `search`, parsed through its CLI.

Both run the same versioned corpus through `MemoryProvider`. The live benchmark
reports its limitations beside its measurements. It must not label these results
as a production semantic-search comparison.

Codex CLI and Claude Code subscription sessions remain agent-provider concerns,
separate from memory embedding providers.

## Consequences

- Live database and CLI integration can be tested without storing API keys.
- The benchmark is reproducible and useful for adapter correctness.
- A production-quality hybrid/vector comparison remains pending until a pinned
  embedding provider is selected for both paths.
- GBrain benchmark pages remain in the isolated `gbrain_eval` database because
  its CLI exposes capture but not hard deletion.
