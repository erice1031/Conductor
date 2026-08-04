# ADR 0015: Durable review-evidence artifacts

## Status

Accepted

## Context

Builder changes, review output, audit events, traces, and metrics were durable
but spread across a worktree and transactional records. An operator needs one
integrity-verifiable handoff before deciding whether to accept, publish, or
discard a change.

## Decision

Define a provider-independent JSON artifact store. After a successful
build-review workflow, the CLI composition layer creates a deterministic
evidence manifest containing:

- builder and reviewer task details and executions;
- audit events, traces, and execution metrics;
- isolated workspace path, branch, status, and diff summary;
- the pending operator decision; and
- the automatic actions that remain prohibited.

The local adapter writes the manifest with owner-only permissions under
`brain/artifacts/` and returns its URI, media type, byte size, and SHA-256
digest. The artifact ID derives from the builder task ID, so an idempotent
workflow retry replaces the same deterministic bundle.

## Consequences

Every successful engineering workflow has a portable, inspectable review
handoff. Artifact creation does not commit, merge, push, deploy, or grant
approval. Object-storage adapters and signed attestations can implement the same
contract later.
