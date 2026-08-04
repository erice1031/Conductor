# ADR 0026: Loopback-authenticated Mission Control

## Status

Accepted

## Context

Operators need one surface for queues, workflow progress, traces, accounting,
and audit evidence. Serving operational state without authentication would
expose goals, metadata, and execution output. Binding a bearer-token server to
the network over plain HTTP would expose the token itself.

## Decision

Mission Control runs as a separate read-only application over the existing
durable query contracts. Its static browser shell contains no operational data.
All `/api/*` routes require a bearer token supplied through
`CONDUCTOR_CONTROL_TOKEN`; configured and presented tokens are SHA-256 digested
and compared in constant time. Tokens must contain at least 32 bytes.

The server accepts only `GET`, sends no-store, CSP, anti-framing, MIME-sniffing,
and referrer headers, and refuses every bind address except IPv4 loopback, IPv6
loopback, and `localhost`. The browser retains its token in `sessionStorage` so
closing the tab or browser session removes it.

The dashboard exposes recent tasks and workflows, queue summaries, step
progress, task audit events, trace counts, normalized usage, cost-estimation
status, and budget charges. No mutation endpoint exists in this slice.

## Consequences

- Operational data is unavailable before explicit browser authentication.
- The first dashboard is safe for one local operator without claiming remote or
  multi-user security.
- API integration tests cover authentication, limits, missing resources, method
  rejection, and security headers.
- Pause, cancel, retry, approvals, notifications, remote TLS, and user identity
  remain separate policy-bearing slices.
