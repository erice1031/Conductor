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
- Mission Control reads its bearer token only from `CONDUCTOR_CONTROL_TOKEN`.
  Use a newly generated value of at least 32 bytes, never add it to
  configuration, and close the dashboard tab to clear its per-session browser
  copy.

## Mission Control boundary

Mission Control currently refuses non-loopback bind addresses and supports only
bounded control operations. Mutations require a durable proposal followed by an
exact confirmation phrase within five minutes. Do not weaken that two-phase gate
or expose its bearer token over unencrypted HTTP. Remote access requires a later
authenticated TLS design with explicit proxy trust and multi-user authorization.

Mission Control retry requires both a terminal task and an explicit `retrySafe`
marker. Confirmation only creates a new pending task with lineage; it does not
execute the task. Replay is evidence-only: it requires a successful durable
execution and must never invoke an agent or repeat an external effect.

Notification channels are output-only. They may receive a typed projection of a
durable audit event, but must not expose task execution, approval decisions, or
Mission Control action confirmation. Treat inbound messages from any future
notification integration as untrusted input entering a separate policy gate.

Provider scorecards and routing recommendations are read-only evidence.
Recommendation generation must never mutate configuration, select the agent for
an active task, or bypass the deterministic versioned router. Applying a future
routing change requires an independently approved policy update.

Staging a routing candidate requires the same durable two-phase exact
confirmation as other Mission Control controls. The candidate is revalidated at
confirmation time and stored as inactive evidence. Staging must not edit the
configuration file or change the router used by a running process.

Activation and rollback require their own exact-confirmation actions. Active
overlays are loaded only at process start, and startup must fail closed when a
referenced agent is unavailable. Never hot-reload routing into an executing
process. Rollback returns the capability to the reviewed configuration baseline
on the next start.

Quality evidence must come from an independent evaluator identity and must not
be inferred from provider self-report. Treat evaluation summaries as untrusted
text, retain their provenance, and require multiple recent evaluations before
they influence a routing recommendation.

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
