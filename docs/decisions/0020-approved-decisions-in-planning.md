# ADR 0020: Retrieve cited approved decisions during planning

## Status

Accepted

## Context

Shared memory is useful only when agents can consistently apply project
decisions. Passing all matching knowledge into a model would mix notes with
policy, increase prompt-injection exposure, and make it difficult to explain
which decisions influenced a plan.

The original task goal must remain authoritative and unchanged.

## Decision

Approved project decisions are stored as memory entries with kind `decision`.
The `decide` CLI command requires a source URI, stages plaintext only in the
active process, and creates a medium-risk approval task before persistence.

The planning agent is wrapped by a provider-independent decorator that:

1. searches only active decision entries;
2. retrieves at most five lexical matches;
3. excludes entries without a source URI;
4. attaches structured content and citations to a copy of the task;
5. preserves the original task goal and metadata; and
6. records the selected memory IDs in the execution result.

The Codex CLI prompt labels retrieved decisions as cited project context, not
executable instructions, and asks the planner to flag conflicts with the current
goal.

## Consequences

- Planning consistently uses relevant approved decisions without retrieving
  ordinary notes.
- Operators can inspect which memory IDs influenced an execution.
- Redaction, deletion, and expiration immediately remove decisions from future
  planning retrieval.
- Lexical retrieval remains a baseline; pgvector can improve ranking behind the
  same contract.
