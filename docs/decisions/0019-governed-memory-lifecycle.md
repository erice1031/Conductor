# ADR 0019: Govern memory lifecycle through explicit provider operations

## Status

Accepted

## Context

Durable shared memory can preserve content longer than intended, surface
superseded decisions, or retain sensitive data. Search-only filtering is
insufficient because operators need attributable, approval-gated lifecycle
actions with evidence of what changed.

Semantic contradiction detection also risks overstating certainty. A lexical
store cannot determine which of two claims is true.

## Decision

Extend the memory provider boundary with:

- irreversible redaction that replaces content while retaining its prior digest;
- permanent deletion with a mutation receipt;
- expiration timestamps and explicit retention pruning;
- conservative contradiction candidates for differing active entries that share
  one provenance source URI.

Every mutating CLI operation is a high-risk Conductor task and therefore
requires interactive approval. Receipts record the entry, action, prior content
digest, reason, and timestamp in the durable execution and audit trail.

Expired, redacted, and deleted content is excluded from retrieval. Redaction
preserves a non-sensitive marker and digest; deletion removes the row.

## Consequences

- Operators can demonstrate that governed content is no longer retrievable.
- Destructive operations remain attributable and approval-gated.
- Conflict candidates require human or agent review; they are not truth
  judgments.
- PostgreSQL/pgvector and GBrain adapters must implement equivalent lifecycle
  semantics before adoption.
