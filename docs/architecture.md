# Architecture

## Context

Conductor coordinates heterogeneous AI workers without making any model, agent
framework, memory store, or tool runtime the center of the system. OpenClaw,
GBrain, Codex, Claude Code, Gemini, Ollama, and future systems are adapters at
the platform boundary.

## System shape

```text
Operator / API / UI
        |
Application core
  task lifecycle
  routing policy
  approval gates
  workflow execution
        |
Stable contracts (ports)
        |
Adapters
  models | agents | memory | tools | storage | telemetry | notifications
        |
External systems and isolated workspaces
```

The dependency direction always points inward. The core imports contracts but
does not import a provider SDK.

Subscription-authenticated coding tools and API-backed model services are
different provider classes. Codex CLI and Claude Code may use their signed-in
subscriptions for agent work; that authentication is not reused as an embedding,
reranking, or synthesis API credential.

## Components

### Contracts

`@conductor/contracts` contains domain values and narrow interfaces. It is the
compatibility boundary between orchestration and integrations. Contracts remain
small and should evolve through deliberate, versioned changes.

### Core

`@conductor/core` owns task lifecycle and orchestration policy. It creates no
network clients, reads no environment variables, and knows no vendor names.
Composition roots inject every capability.

### Adapters

`@conductor/adapters` will contain separately testable implementations of the
contracts. The first adapters are in-memory storage, deterministic routing, and
a deny-by-default approval policy. Provider-specific adapters should eventually
move into focused workspace packages when their dependency weight warrants it.

### Entry points

Applications are composition roots. The CLI currently demonstrates a complete
local task lifecycle. A control API and Mission Control UI can be added without
moving policy into presentation layers.

## Task lifecycle

```text
pending -> planning -> [awaiting_approval] -> running -> succeeded
                                                |
                                                +-> failed

awaiting_approval -> cancelled
```

The application core owns transitions. Persistent stores will enforce optimistic
concurrency so multiple workers cannot advance one task simultaneously.

## Routing

Routing begins as deterministic policy:

1. Classify a task into an explicit capability.
2. Filter agents by availability, permissions, and capability.
3. Apply ordered, versioned rules.
4. Record the chosen agent and human-readable reason.
5. Fail closed when no valid route exists.

Historical scorecards may later recommend policy changes. They must not silently
rewrite routing policy.

## Approvals and risk

Every task has a risk level. Low-risk work can be automatic when policy permits.
Other work enters an approval state before execution. Tools will also carry
declared effects such as read, write, external communication, deletion, secret
access, or deployment. The strictest applicable policy wins.

An approval records the exact proposed action, actor, scope, expiration, and
decision. Approval of one action cannot authorize a materially different one.

## Workspaces and isolation

Each execution receives a scoped workspace. Code work should use Git worktrees
or equivalent isolated checkouts. Tool adapters receive allowlisted capabilities
rather than unrestricted host access. Network and filesystem boundaries will be
explicit.

The initial builder creates a detached Git worktree only after approval. Codex
receives `workspace-write` for that worktree, not the primary checkout.
Completed changes remain uncommitted for inspection, and cleanup refuses to
remove a modified worktree.

A review is a separate task linked to the builder task ID. The reviewer resolves
the existing worktree, invokes Codex's dedicated uncommitted-review mode, and
persists findings as an independent execution. It receives no write sandbox.
This is role and session separation; provider diversity remains future work.

Workspace inventory is derived from Git, which remains the source of truth for
active worktrees. Review status comes from durable linked tasks. Accepting a
workspace attaches its detached checkout to a validated new branch; discarding
force-removes only the explicitly selected worktree. Both are high-risk,
approval-gated lifecycle tasks.

The initial composite engineering workflow is deliberately sequential:

```text
approved build -> successful builder -> linked read-only review -> operator decision
```

Denial or builder failure terminates before review. Review failure preserves the
builder worktree for diagnosis. Accept and discard remain separate tasks and are
never invoked automatically.

## Durable workflow graph

Workflows persist their complete step set and dependency edges before execution.
Graph creation rejects cycles, unknown dependencies, self-dependencies,
duplicate step keys, and reuse of one task across multiple steps. The scheduler
materializes only dependency-ready steps, and independent roots may become ready
together.

Step status advances separately from task status so operators can distinguish
dependency blocking from agent execution. The build-review workflow records
`build -> review` durably and exposes it with
`conductor workflow <workflow-id>`. A worker atomically claims a ready step with
a bounded lease. Operators can use `conductor reconcile-workflow <workflow-id>`
to mark expired running steps failed without assuming whether their effects
completed.

Each step also declares `read` or `write` access and a concurrency key naming
the protected resource. Reads may run together, while writes exclude every other
ready or running access with the same key. A waiting writer prevents later reads
from bypassing it. Missing declarations default to `write/default`, which favors
safety over concurrency. A bounded executor runs compatible ready steps as one
wave and records all outcomes before scheduling the next wave.

Retry policy is part of the durable graph. Write steps have one attempt and
cannot be automatically replayed. Read-only steps may point to a fresh task
after failure until their bounded `maxAttempts` value is reached. Engineering
review uses at most three attempts; review findings are valid results and do not
trigger retries. Retries are reserved for failed reviewer execution.

## Durable execution budgets

Budget policy can bind positive execution-count, token, and elapsed-time limits
to task, workflow, agent, and provider scopes. After routing and authorization,
Conductor atomically reserves all applicable scopes in SQLite before moving the
task to running. One exhausted shared scope rolls back the entire reservation,
marks the task failed, records `budget.denied`, and prevents agent invocation.

Completion or failure settles each reservation with normalized model tokens when
available and measured agent duration. `budget.reserved` and `budget.settled`
audit events explain the decision, and task detail output exposes the durable
charges. Execution count is a hard preflight boundary.
Subscription-authenticated CLIs report tokens and elapsed time after a call, so
those limits are consumption ceilings for future calls rather than guaranteed
per-call hard stops. Scope totals currently have lifetime duration.

## Mission Control

The first Mission Control slice is a separate local application backed by the
same SQLite query contracts as the CLI. It exposes authenticated read-only JSON
routes for health, recent tasks, task details, recent workflows, and workflow
details. The HTML, CSS, and JavaScript shell is public but contains no
operational state. Browser requests attach a bearer token held in per-tab
`sessionStorage`.

The server requires a token of at least 32 bytes from `CONDUCTOR_CONTROL_TOKEN`,
hashes both presented and configured values before a constant-time comparison,
sends restrictive CSP and anti-framing headers, rejects non-GET methods,
disables caching, and refuses non-loopback bind addresses. This boundary is
intentionally single-operator and local-only.

Approval visibility is a bounded query over tasks in `awaiting_approval`.
Artifact-producing adapters write through a registry decorator that saves the
immutable file first and then its identity, owner task, digest, media type,
size, URI, and creation time in transactional state. The registry does not
backfill or guess ownership for older files.

Agent health is derived from durable execution metrics grouped by agent. The
most recent recorded failure yields `degraded`; a most recent success or
cancellation yields `healthy`. Counts and last-seen timestamps provide context.
This is historical health evidence, not a heartbeat or process-liveness claim.

Control mutations use a durable two-phase protocol. A bearer-authenticated
operator proposes one typed action against one target; SQLite stores the exact
summary, requester, SHA-256 confirmation digest, and five-minute expiry. A
second request must reproduce the generated phrase before the action and its
confirmation record are committed in one transaction.

Pausing a workflow changes its status to `paused` and returns unclaimed `ready`
steps to `pending`. Running steps may finish, but status derivation preserves
the pause while unfinished work remains. The executor treats `paused` as a clean
stopping condition. Resume restores scheduling. Task cancellation uses the same
immediate-pending versus cooperative-in-flight semantics as the CLI and records
its Mission Control requester in task audit history.

Retry and replay are deliberately different operations. Retry is restricted to
failed or cancelled tasks whose metadata explicitly sets `retrySafe`. A
confirmed retry creates a new pending task and records its source task, root
task, and retry attempt; it never invokes an agent within the control request.
Replay is restricted to successful tasks with durable execution evidence. It
adds an audit event that the stored result was re-presented and never creates a
task or repeats the underlying effect.

Notifications are deterministic projections of selected durable audit events,
not a second source of operational state. Mission Control exposes the bounded
projection through an authenticated read endpoint and renders it as an in-app
attention feed. The outbound notification port is deliberately delivery-only: a
channel receives a typed notification and has no task, approval, or control
capability. External channel adapters and delivery retries are later concerns.

Provider scorecards aggregate execution metrics by provider and task capability.
Recommendation generation requires at least two providers with five samples
each, then identifies only material success-rate or latency differences. The
result is advisory data in Mission Control, not a routing decision. Applying it
requires a separate explicit approval flow and a new deterministic policy
version.

Candidate acceptance revalidates the current evidence at confirmation time and
stores an immutable staged policy version with capability, provider, agent,
scorecard snapshot, requester, and source action. Staging does not update
configuration or the live router. The runtime records the configured
`routing.policyVersion`; activation and rollback remain separate control
operations.

Activation and rollback use independent two-phase actions. At activation, any
older active overlay for the same capability becomes superseded. The CLI reads
active overlays once at startup, validates that every referenced agent is
registered, and builds a deterministic rule set plus a composite policy version.
Running processes never hot-reload routing. Rolling back an active overlay marks
it rolled back, so the next process start returns that capability to the
configured baseline.

Scorecards are bounded to the previous 30 days at query time. Independent
quality evaluations are separate durable records keyed to the evaluated task,
with evaluator identity, normalized score, summary, and timestamp. A provider
needs at least three quality evaluations as well as five recent executions to
qualify for a routing comparison. Quality leads ranking; success and latency
break comparable-quality ties.

## Memory

Memory is a port with ingestion, retrieval, provenance, retention, redaction,
conflict discovery, and deletion policies. PostgreSQL/pgvector is the approved
baseline implementation target. GBrain remains an optional enriched-memory
adapter, not a source of truth for task state. Operational state belongs in the
task store; knowledge belongs in memory. Every retrieved item must retain
provenance.

The first memory adapter uses a dedicated SQLite database, separate from
transactional task state. Approved content is staged only in the active process;
the task record contains its digest rather than the content. Stored entries
include source, capture time, originating task, and content hash. Retrieval is a
bounded lexical baseline whose typed contract can later support vector or graph
backends.

Lifecycle mutations are high-risk tasks. Redaction irreversibly replaces content
while retaining its digest, deletion removes the row, and retention pruning
deletes expired rows. Each produces a receipt in the durable execution record.
Conflict discovery only identifies differing active entries with the same source
URI; it does not claim which entry is true.

Approved project decisions are a distinct memory kind. A bounded decorator
retrieves only active, cited decisions before planning and attaches them to a
copy of the task, leaving the durable goal unchanged. The planner receives
citations and treats the entries as project context rather than executable
instructions. Selected memory IDs are included in the execution result for
inspection.

The live evaluation adapters include PostgreSQL/pgvector with a deterministic
local feature-hash embedding and GBrain's credential-free keyword CLI. These
verify the integration boundaries without API keys. They are not substitutes for
a production semantic embedding comparison.

## Observability

Every execution will emit a trace containing:

- task, workflow, and execution identifiers;
- routing policy version and rationale;
- agent, model, and tool identifiers;
- timing, token usage, and estimated cost;
- approval and policy decisions;
- input/output artifact hashes;
- errors and retry decisions.

Sensitive content is redacted before emission. Logs are not memory.

The local trace store persists W3C-sized trace and span identifiers, parent
relationships, timestamps, status, and structured attributes. Core orchestration
emits root execution spans with child routing, authorization, and agent spans.
The contract remains independent of an SDK; a future OTLP adapter can translate
these records into OpenTelemetry data without changing task logic.

Execution metrics are transactional records keyed by task. They capture outcome,
latency, provider/model identity, normalized token usage when supplied, and
failure messages. Cost estimation has an explicit status and reason; absent
pricing is represented as unavailable rather than zero.

Successful engineering workflows produce a deterministic JSON evidence bundle
behind the artifact-store port. The local adapter writes private files and
returns a SHA-256 digest, media type, size, and URI. Bundles contain workspace
state, builder and reviewer evidence, telemetry, and the unresolved operator
decision; artifact generation grants no publication authority.

Draft pull-request handoff is a separate high-risk task. It verifies the
accepted workspace branch, successful linked review, and evidence digest before
requesting approval bound to the exact base branch and title. The resulting
proposal records operator intent but deliberately performs no GitHub action.

Operators can query recent tasks and retrieve a task with its execution and
ordered audit trail through a provider-independent read contract. This view is
read-only and uses transactional task state rather than memory or log files.

## Builder command enforcement

The builder runs inside a workspace-write sandbox. Project-scoped Codex rules
add a second boundary for commands that request escalation outside that sandbox.
They forbid shared Git mutations, publication, deployment, infrastructure tools,
remote-host access, direct transfer tools, and package publishing. Read-only Git
inspection and local build/test commands remain available under normal sandbox
enforcement.

Rules are experimental in Codex and load only for a trusted project layer, so
Conductor validates them with `codex execpolicy check` during every quality
gate. The approval engine remains authoritative for Conductor lifecycle actions.

## Persistence

The MVP should use PostgreSQL for tasks, workflows, approvals, and audit
metadata. A local SQLite adapter can support development. Blob artifacts belong
in object storage or the filesystem behind an artifact contract. Vector or graph
memory is separate from transactional state. Query adapters expose bounded
history and detail reads without coupling operator interfaces to SQLite.

Task creation supports durable idempotency keys enforced by a unique
transactional index. Matching retries reuse the original task and its saved
successful execution. Rebinding a key to different inputs fails, as does
implicit execution from an in-progress, failed, or cancelled state.

Lifecycle writes use compare-and-set status transitions. Cancellation is
immediate before execution and durable-but-cooperative after planning starts. An
active agent is not represented as stopped until it returns; if work completed
after the request, the audit explicitly records that effects may have occurred.
Terminal succeeded and failed states cannot be cancelled.

## Deployment

The first supported topology is a single trusted Mac host with isolated local
workers and durable backups. Processes should later be containerizable, but the
domain model must not depend on Docker or Kubernetes.

## Non-goals for the first milestone

- Unattended production deployments
- Automatic email or messaging
- Self-modifying routing policy
- Broad home-directory or mailbox ingestion
- A plugin marketplace
- Distributed workflow execution
