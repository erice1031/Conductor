# ADR 0001: Use ports and adapters around a small orchestration core

- Status: accepted
- Date: 2026-08-04

## Decision

Conductor's task lifecycle and workflow policy live in a provider-independent
core. Narrow TypeScript contracts define model, agent, memory, tool, approval,
storage, metrics, notification, and workspace ports. External products implement
adapters and are assembled only in application composition roots.

## Rationale

The AI provider and agent-framework landscape changes rapidly. Domain policy is
more durable than any individual SDK. Inverting dependencies lets us test
routing, approvals, and failure behavior without network calls and replace an
integration without rewriting orchestration.

## Consequences

- Provider SDK types do not cross into the core.
- Adapters translate provider errors and usage into Conductor types.
- Contracts require care because they become compatibility boundaries.
- We avoid speculative interfaces: a contract grows only when an implemented
  vertical slice proves the need.

## Alternatives considered

A single application package would be faster for the first provider but would
couple policy to its SDK. Building on OpenClaw as the central domain would
accelerate that integration but make replacement expensive. A microservice
architecture would add operational cost before distributed scaling is required.
