# ADR 0006: Ground workspace lifecycle in Git and audited tasks

- Status: accepted
- Date: 2026-08-04

## Decision

Use `git worktree list` as the source of truth for active builder workspaces.
Resolve review status from durable review tasks linked to the builder task ID.

Expose four operations:

- list and inspect without approval;
- accept by creating a validated branch in the selected worktree;
- discard by force-removing the selected worktree and uncommitted changes.

Accept and discard are high-risk Conductor tasks with exact-effect approval and
durable audit events.

## Rationale

A separate workspace registry can drift from Git after manual operations or
failures. Git already owns worktree and branch state. Conductor's task store
owns orchestration history, review linkage, approvals, and outcomes.

## Consequences

- Manually created worktrees under Conductor's configured workspace root appear
  in inventory.
- Accepted branches remain checked out in their worktree and cannot be checked
  out elsewhere until that worktree is removed.
- Discard is intentionally destructive and names deletion of uncommitted changes
  in its approval request.
- No operation commits, pushes, merges, or deploys.
