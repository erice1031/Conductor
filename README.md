# Conductor

Conductor is a secure, observable AI operations platform for coordinating
specialized agents, tools, memory, and human approvals.

The project is at its foundation milestone. The current code proves the central
boundary: core orchestration depends on contracts, while model vendors, memory
systems, tools, and storage remain replaceable adapters.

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

The demonstration CLI has no network access and invokes no external model.

## Status

Milestone 0 is scaffolded. No production provider, persistence, or autonomous
tool execution is enabled. See [the roadmap](docs/roadmap.md) for the planned
sequence.

## Security

Read [SECURITY.md](SECURITY.md) before adding provider credentials or tools.
