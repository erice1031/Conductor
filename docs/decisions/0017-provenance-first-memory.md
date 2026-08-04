# ADR 0017: Provenance-first shared memory

## Status

Accepted

## Context

Conductor needs shared project knowledge without confusing it with transactional
task state or silently retaining unattributed text. The initial slice must
establish durable semantics before evaluating vector and graph backends.

## Decision

Define typed memory entry, provenance, ingestion, and search-result contracts.
Every entry requires a source and capture time and may include a source URI and
originating task ID. Content receives a SHA-256 digest.

Use a dedicated `brain/memory.sqlite` adapter for the lexical baseline.
`remember <source> <content>` is a medium-risk, approval-gated task. Content is
staged in process and only its digest enters transactional task metadata; after
approval, the memory agent writes the content to the separate memory store.
`recall <query>` is read-only and returns bounded, ranked results with complete
provenance.

## Consequences

Agents can share durable cited knowledge across processes without making memory
the task-system source of truth. The baseline search is intentionally simple;
retention, deletion, contradiction handling, redaction, semantic retrieval, and
GBrain evaluation remain later Milestone 3 work.
