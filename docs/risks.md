# Risk register

| Risk                                       | Impact                                   | Initial mitigation                                                                                 |
| ------------------------------------------ | ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Prompt injection through retrieved content | Unauthorized tool use or data disclosure | Treat content as untrusted; separate instructions from data; enforce tool policy outside the model |
| Excessive tool permissions                 | Destructive host or external actions     | Capability-scoped adapters, sandboxing, allowlists, and exact-action approvals                     |
| Secret leakage                             | Credential compromise                    | Environment or secret manager only; redaction; no secrets in prompts, logs, memory, or Git         |
| Incorrect routing                          | Poor quality, latency, or cost           | Deterministic versioned rules, explicit rationale, fail-closed behavior, and scorecards            |
| Agent loops and runaway spend              | Cost and availability failure            | Step, time, token, and currency budgets with bounded retries and cancellation                      |
| Concurrent workspace writes                | Lost or inconsistent code changes        | Isolated worktrees, leases, optimistic concurrency, and serialized integration                     |
| Memory poisoning or staleness              | Incorrect future decisions               | Provenance, confidence, recency, contradiction flags, review, retention, and deletion              |
| Provider outage or behavior change         | Workflow interruption                    | Adapter contract tests, health checks, controlled failover, and pinned SDK versions                |
| Approval ambiguity                         | Authorization exceeds operator intent    | Bind approval to action, arguments, scope, actor, expiration, and artifact hash                    |
| Observability captures sensitive data      | Privacy or compliance failure            | Structured allowlisted fields, redaction before emission, encryption, and retention limits         |
| Model output treated as truth              | Unsafe or incorrect actions              | Evidence requirements, independent review for material work, and human gates                       |
| Platform abstraction becomes excessive     | Slow delivery and brittle interfaces     | Add contracts only at real change boundaries; validate each with a vertical slice                  |

The highest-priority threat model before external tools are enabled covers
prompt injection, confused-deputy behavior, secret handling, workspace escape,
and approval replay.
