# Security policy

Conductor is pre-release software and must not yet control production systems.

## Secrets

- Store credentials in environment variables or an operating-system-backed
  secret manager.
- Never store secrets in configuration files, logs, memory, task metadata,
  prompts, fixtures, commits, or screenshots.
- The local `secrets/` directory is ignored as defense in depth; it is not a
  long-term secret-management solution.
- Use narrowly scoped, revocable credentials for every provider and tool.
- Codex CLI authentication remains under `$CODEX_HOME`. Treat `auth.json` like a
  password; never copy it into this repository or expose it to worker output.

## Action policy

External communication, deletion, deployment, infrastructure changes, secret
access, and repository publication require explicit approval. An adapter must
fail closed when policy or approval infrastructure is unavailable.

Codex builders also load project rules from `.codex/rules/conductor.rules`.
Those rules forbid escalation into commits, pushes, releases, remote hosts,
infrastructure runtimes, direct network transfer, and package publication. Rules
supplement the workspace sandbox and approval engine; they do not replace either
boundary.

## Reporting

Until a private reporting channel exists, do not open public issues containing
vulnerability details or credentials. Contact the repository owner privately.
