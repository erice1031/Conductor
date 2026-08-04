# ADR 0016: Approval-gated draft pull-request proposals

## Status

Accepted

## Context

Milestone 2 requires Conductor to hand a reviewed local change to an operator
for draft pull-request approval. Creating a GitHub pull request is an externally
visible publication action and remains forbidden by project execution policy.
Approval must also be tied to reviewed evidence rather than an arbitrary branch.

## Decision

Add a local `draft_pr_proposal` agent and
`propose-pr <builder-task-id> <base-branch> <title>` command. Before the
high-risk task reaches interactive approval, Conductor identifies the exact
builder, base branch, and title in the approval summary. After approval, the
agent verifies:

- the builder worktree was accepted onto a named branch;
- the latest linked review succeeded; and
- the content-hashed review-evidence artifact exists.

The output records the approved draft title, base and head branches, task IDs,
evidence digest, and `publicationPerformed: false`.

## Consequences

Milestone 2 can request and durably record an exact draft pull-request approval
without granting publication authority. GitHub creation and push remain a
separate future integration with their own explicit approval and policy
boundary.
