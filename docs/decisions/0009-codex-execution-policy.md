# ADR 0009: Enforce builder escalation policy with project Codex rules

- Status: accepted
- Date: 2026-08-04

## Decision

Add trusted project rules under `.codex/rules/` that forbid builder commands
which escalate into:

- shared Git state or repository publication;
- pull requests and releases;
- containers and infrastructure runtimes;
- remote hosts and direct network transfer;
- package publication or account management.

Keep read-only Git inspection and local validation commands unmatched so the
normal sandbox governs them. Validate representative decisions in
`npm run check` using `codex execpolicy check`.

## Rationale

Prompts express intent but are not enforcement. The workspace sandbox isolates
ordinary file edits, while execution rules prevent a builder from escalating to
shared metadata, networked publication, or external runtimes.

## Consequences

- Builders cannot commit or stage their own output; operator lifecycle commands
  retain that responsibility.
- Docker and infrastructure validation requiring their runtimes is unavailable
  until a narrower approved tool workflow exists.
- Direct downloads are blocked for the initial builder role.
- Codex rules are experimental and require a trusted project layer, so their
  syntax and decisions are tested as part of the quality gate.
