# Roadmap

Each milestone ends with a usable, tested vertical slice. Dates are
intentionally excluded until provider choices and operating constraints are
validated.

## Milestone 0 — Foundation

- [x] Establish repository and workspace layout.
- [x] Define provider-independent contracts.
- [x] Implement task creation, deterministic routing, approval gating, and local
      execution.
- [x] Add strict TypeScript, linting, formatting, and tests.
- [x] Document architecture, risks, and security policy.

Exit criterion: the local demonstration passes the full validation suite.

## Milestone 1 — Durable single-agent workflow

- [x] Add validated configuration loading.
- [x] Add SQLite development storage and migrations.
- [x] Add durable audit events and execution results.
- [x] Add read-only durable task history and detail inspection.
- [x] Implement a subscription-authenticated Codex CLI planning adapter.
- [x] Add interactive approvals bound to exact actions.
- [x] Add provider timeouts and bounded retries.
- [x] Add durable operator cancellation requests and atomic state transitions.
- [x] Add durable idempotency keys and successful-execution replay.
- [x] Add durable OpenTelemetry-compatible tracing contracts and spans.

Exit criterion: an operator can submit a planning task, approve it when needed,
and inspect a durable, attributable result after restart.

## Milestone 2 — Engineering workflow

- [x] Add isolated detached Git workspaces.
- [x] Add an approval-gated Codex CLI builder role.
- [x] Integrate a separate read-only reviewer session.
- [x] Add audited list, inspect, accept-to-branch, and discard controls.
- [x] Add a composite approval-build-review-decision workflow.
- [x] Add typed CLI subcommands, human output, JSON mode, and concise errors.
- [x] Add tested project rules that forbid builder escalation into shared Git,
      deployment, remote access, and publication.
- [x] Produce durable artifacts and review evidence without automatic merge or
      deployment.
- [x] Record token use, latency, failures, and explicit cost-estimation status.
- [x] Add an evidence-verified, approval-gated draft pull-request proposal.

Exit criterion: Conductor can prepare a reviewed local change and request
approval for a draft pull request.

## Milestone 3 — Shared memory

- [x] Implement memory ingestion and retrieval with mandatory provenance.
- [x] Define a reproducible GBrain versus PostgreSQL/pgvector evaluation rubric
      and executable lexical baseline.
- [x] Run live credential-free GBrain and PostgreSQL/pgvector adapters against
      the shared benchmark.
- Run a production semantic benchmark with a pinned embedding model and repeated
  measurements.
- [x] Add retention, redaction, contradiction, and deletion workflows.
- [x] Store approved decisions and retrieve them during task planning.

Exit criterion: multiple agents retrieve the same cited project decisions while
transactional task state remains independent.

## Milestone 4 — Multi-agent workflows

- [x] Add a durable workflow graph and dependency scheduling.
- [x] Support parallel read-only steps and controlled write serialization.
- [x] Add reconciliation and reviewer loops with bounded retries.
- [x] Add budgets at task, workflow, agent, and provider levels.

Exit criterion: a research-build-review workflow survives process interruption
and explains every routing and retry decision.

## Milestone 5 — Mission Control

- [x] Add an authenticated control API and browser UI.
- [x] Show queues, approvals, traces, costs, artifacts, and agent health.
- [x] Add exact approval-gated pause, resume, and cancel controls.
- [x] Add retry and safe replay controls.
- [x] Add notifications without granting notification channels execution
      authority.

Exit criterion: an operator can understand and control every active workflow
from one interface.

## Milestone 6 — Evidence-based routing

- [x] Add provider scorecards from durable execution evidence.
- [x] Add recommendation-only routing candidates with minimum sample thresholds.
- [x] Require exact confirmation and a new inactive policy version before
      accepting a routing candidate.
- [x] Add a separate approval boundary for activating or rolling back a staged
      policy version.
- [x] Add time windows and independent workload-quality evaluation beyond
      outcome, latency, token, and cost evidence.

Exit criterion: routing changes are evidence-backed, reviewable, and never
silently applied.

## Later

Scheduling, OpenClaw, Synology, GitHub, MCP, Gmail, Calendar, Slack, Home
Assistant, and plugin discovery are later integrations. Each must pass the same
contracts, security model, and audit requirements.
