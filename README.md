# Conductor

Conductor is a secure, observable AI operations platform for coordinating
specialized agents, tools, memory, and human approvals.

The project is in its durable single-agent milestone. Core orchestration depends
on contracts, while model vendors, memory systems, tools, and storage remain
replaceable adapters.

## Principles

- Humans control destructive and externally visible actions.
- Roles and capabilities are independent of model vendors.
- Routing decisions are deterministic, versioned, and explainable.
- Memory belongs to the platform, not an individual agent.
- Runtime actions must be observable and auditable.
- Provider credentials never enter source control.

## Repository layout

```text
apps/cli/          Minimal executable composition root
packages/contracts Stable domain and provider contracts
packages/core/     Provider-independent orchestration
packages/adapters/ Initial local adapters
docs/              Architecture, roadmap, risks, and decisions
config/            Safe configuration examples
brain/             Local runtime memory data (ignored)
logs/              Local runtime logs (ignored)
secrets/           Local secrets (ignored)
workspaces/        Isolated agent workspaces (ignored)
```

## Development

Requirements: Node.js 22 or newer and npm 11 or newer.

```bash
npm install
npm run check
npm run dev -- "Plan the first provider integration"
```

Without `OPENAI_API_KEY`, the CLI uses a local demonstration planner. With the
key set in the process environment, it invokes the configured OpenAI model
through the Responses API. In both modes, tasks, results, and audit events are
stored in `brain/conductor.sqlite`.

Never put the key in a tracked file.

## Status

Milestone 1 now includes validated configuration, SQLite persistence, durable
audit events and results, exact-action interactive approvals, and an optional
OpenAI planning adapter. No autonomous tool execution is enabled.

## Security

Read [SECURITY.md](SECURITY.md) before adding provider credentials or tools.
