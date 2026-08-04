# ADR 0018: Evaluate memory backends through the provider contract

## Status

Accepted

## Context

Conductor needs shared, cited project memory without coupling transactional task
state to a specific retrieval product. GBrain and a direct PostgreSQL/pgvector
implementation operate at different abstraction levels: GBrain is a complete
agent-facing brain, while pgvector is a vector-search extension inside
PostgreSQL.

A feature checklist alone cannot establish retrieval quality, and vendor
benchmarks are not directly comparable when corpora, embeddings, ranking, and
hardware differ.

## Decision

Conductor will evaluate every memory backend through `MemoryProvider` with the
same versioned corpus, relevance judgments, query limit, and provenance
requirements.

The initial harness reports:

- precision at k;
- recall at k;
- mean reciprocal rank;
- provenance completeness;
- total ingestion latency; and
- total query latency.

The repository's SQLite lexical store is the first executable baseline. Live
GBrain and PostgreSQL/pgvector adapters must run the same fixture set before a
performance decision is recorded.

The operator approved PostgreSQL/pgvector as the baseline implementation target
on 2026-08-04. GBrain remains an optional enriched-memory adapter. This
architecture choice does not replace the live comparative benchmark.

## Consequences

- Product capability comparisons remain distinct from measured benchmark
  results.
- GBrain can remain an optional enriched brain adapter without becoming
  Conductor's transactional task store.
- PostgreSQL/pgvector can be evaluated as a smaller, composable persistence and
  retrieval baseline.
- The small initial corpus validates the harness, not production relevance or
  scale.
