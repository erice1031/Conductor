# ADR 0027: Evidence-derived Mission Control observability

## Status

Accepted

## Context

Mission Control needs dedicated views for approval work, generated artifacts,
and agent health. Scraping arbitrary execution output for artifact-looking
objects is unreliable. Declaring agents online without a heartbeat would create
false operational confidence.

## Decision

The approval queue is a bounded durable query for tasks in `awaiting_approval`,
ordered oldest first.

Artifact creation uses a registry decorator. It writes the private artifact
through the existing file store, then registers its ID, optional owner task,
media type, URI, SHA-256 digest, size, and creation time in SQLite. Mission
Control lists only registered artifacts. Existing files are not scanned or
assigned guessed owners.

Agent health is calculated from durable execution metrics. For each agent, the
API returns provider identity, outcome counts, latest outcome, and last-seen
time. A latest failure is `degraded`; a latest success or cancellation is
`healthy`. Agents with no execution evidence are omitted rather than declared
healthy.

The authenticated API adds read-only `/api/approvals`, `/api/artifacts`, and
`/api/agents` endpoints. Dashboard panels display these alongside existing
queues, workflows, traces, accounting, and budgets.

## Consequences

- Every displayed artifact has a durable integrity record and optional owner.
- Historical artifact files remain accessible through their prior workflow
  evidence but do not appear in inventory until explicitly migrated.
- Health labels are explainable from execution evidence and do not claim active
  reachability.
- Heartbeats, capability inventory, and active provider probes remain future
  enhancements.
