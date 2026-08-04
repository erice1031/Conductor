# ADR 0004: Isolate builder tasks in approval-gated detached worktrees

- Status: accepted
- Date: 2026-08-04

## Decision

Classify coding tasks as high risk and obtain interactive approval before
invoking the builder. The builder creates a detached Git worktree under the
ignored `workspaces/` directory and launches Codex CLI with `workspace-write`
inside that directory.

Do not automatically commit, create a branch, push, open a pull request, merge,
deploy, or remove a worktree containing changes.

## Rationale

The primary checkout must remain stable while an agent edits code. Detached
worktrees isolate filesystem and index changes without reserving or advancing a
branch. Delaying creation until after approval ensures authorization precedes
the first mutation.

## Consequences

- Each accepted builder task consumes disk space until explicitly reviewed.
- Human review decides whether to create a branch and retain the changes.
- A future workspace registry must expose status and safe cleanup controls.
- Independent review must run read-only before publication is considered.
