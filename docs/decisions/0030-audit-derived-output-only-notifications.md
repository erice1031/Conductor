# ADR 0030: Audit-derived output-only notifications

## Status

Accepted

## Context

Operators need a compact view of events requiring attention. A Slack, email, or
other messaging integration can become an accidental command channel if
notification delivery and operational authority share an interface. Maintaining
a separate mutable notification state would also risk disagreeing with the
durable audit history.

## Decision

Notifications are deterministic, bounded projections of selected durable audit
events. The initial projection includes approval requests, budget denials, safe
retry requests, and terminal task outcomes. Each notification retains the source
event ID, task ID, occurrence time, kind, severity, subject, and message.

Mission Control exposes the projection through its authenticated read API and
renders it in the local dashboard. The notification provider contract is
delivery-only: a provider has an identity and can receive a typed notification.
It has no method to create or execute tasks, approve work, or confirm control
actions.

External delivery adapters, subscriptions, acknowledgements, and delivery retry
state are deferred. Any future inbound message is untrusted input and must enter
through a separate authorization and approval boundary.

## Consequences

- Notification content remains traceable to immutable operational evidence.
- Rebuilding the feed cannot invent or lose the underlying event.
- A compromised delivery channel has no authority through the notification
  interface.
- The initial feed has no read/unread or acknowledgement state.
- External delivery reliability requires a later durable outbox design.
