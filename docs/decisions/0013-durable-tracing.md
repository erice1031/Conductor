# ADR 0013: Durable OpenTelemetry-compatible tracing

## Status

Accepted

## Context

Audit events explain durable decisions but do not model timing, nesting, or a
single execution path. Conductor needs traces that can later flow to standard
observability systems without coupling orchestration logic to one SDK or
collector.

## Decision

Define a provider-independent trace store with start, end, and task-query
operations. Spans contain:

- 128-bit lowercase hexadecimal trace IDs;
- 64-bit lowercase hexadecimal span IDs;
- optional parent span IDs;
- task ID, operation name, timestamps, status, and structured attributes.

SQLite persists spans and their parent relationships. The core emits a root
`conductor.task.execute` span with child routing, authorization, and agent
execution spans. Errors use standard-style `error.type` and `error.message`
attributes. Task detail queries return the spans, and human CLI output shows the
trace ID and span summary.

## Consequences

Local executions are durably correlated and timed across process restarts. The
shape maps cleanly to OpenTelemetry and W3C trace identifiers, but this decision
does not yet add an OTLP exporter, sampling, baggage, or remote parent
propagation. Those belong in adapters and deployment configuration.
