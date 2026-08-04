# ADR 0014: Durable execution accounting

## Status

Accepted

## Context

Durable results and traces show what happened, but operators also need
comparable usage and performance data. Codex CLI emits normalized token counts.
The current subscription-authenticated configuration does not provide a reliable
per-token price, so treating missing cost as zero would be misleading.

## Decision

Persist one execution-metrics record per task containing:

- agent, outcome, latency, and recording time;
- provider and model when returned by the agent;
- input, output, and total tokens when available;
- failure text for failed executions; and
- cost status, reason, and an optional estimate.

Metrics are updated transactionally for succeeded, failed, and cooperatively
cancelled agent executions. The initial pricing policy records cost as
`unavailable` with a reason. It does not infer dollar cost for subscription
usage. Task detail queries and the human CLI expose the saved metrics.

## Consequences

Operators can compare latency, failures, and token use across durable tasks.
Machine-readable JSON distinguishes unavailable pricing from a real zero-dollar
estimate. A future versioned pricing adapter can populate estimated cost without
changing orchestration or persistence contracts.
