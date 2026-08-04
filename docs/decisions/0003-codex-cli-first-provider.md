# ADR 0003: Use Codex CLI as the first live agent adapter

- Status: accepted
- Date: 2026-08-04

## Decision

Use `codex exec` as Conductor's first live agent integration. Reuse the user's
saved ChatGPT authentication, request JSONL output, run ephemerally, and enforce
a read-only sandbox for planning tasks.

The direct OpenAI API adapter is removed from the active foundation. It can
return later as an independent provider when API billing is desired.

## Rationale

The operator already has subscription-authenticated Codex access. The CLI
provides a supported non-interactive interface and machine-readable events
without requiring a separately billed API key.

## Consequences

- The host must have Codex CLI installed and authenticated.
- Subscription limits and model availability are controlled by the account.
- Conductor records the Codex thread identifier and reported token usage.
- Planning remains read-only. Future builder roles require a separate
  `workspace-write` policy and an approval-bound isolated workspace.
- `$CODEX_HOME/auth.json` is sensitive and must never be copied into Conductor,
  logs, workspaces, or source control.
