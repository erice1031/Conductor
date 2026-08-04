# ADR 0005: Review builder output in a separate read-only Codex session

- Status: accepted
- Date: 2026-08-04

## Decision

Represent review as a new task linked to a builder task ID. Resolve the
builder's existing worktree and invoke `codex exec review --uncommitted` in an
ephemeral session. Persist the review independently from the builder result.

## Rationale

Codex's dedicated review mode is designed to report prioritized findings without
modifying the working tree. A separate task and session prevent the builder's
conversation from becoming the review context and create an explicit audit
boundary.

## Consequences

- Review requires the builder worktree to still exist.
- The same subscription-backed provider currently fills both roles, but in
  separate sessions with different permissions.
- Cross-provider review remains a future option behind the `Agent` contract.
- Codex CLI 0.146.0 rejects a custom prompt together with `--uncommitted`
  despite advertising a prompt argument in help, so the adapter uses the
  built-in uncommitted review preset.
