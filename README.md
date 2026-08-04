# Conductor

Conductor is a secure, observable AI operations platform for coordinating
specialized agents, tools, memory, and human approvals.

The project is in its durable single-agent milestone. Core orchestration depends
on contracts, while model vendors, memory systems, tools, and storage remain
replaceable adapters.

## Principles

- Humans control destructive and externally visible actions.
- Roles and capabilities are independent of model vendors.
- Routing decisions are deterministic, versioned, and explainable.
- Memory belongs to the platform, not an individual agent.
- Runtime actions must be observable and auditable.
- Provider credentials never enter source control.
- Builder command escalation is constrained by tested project Codex rules.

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
npm run conductor -- help
```

`npm run check` includes `codex execpolicy` tests for allowed validation
commands and forbidden publication, deployment, remote-access, and shared-Git
commands.

The CLI invokes the locally installed Codex CLI in non-interactive mode and
reuses its saved ChatGPT authentication. Conductor launches it ephemerally in a
read-only sandbox by default. Tasks, results, usage, and audit events are stored
in `brain/conductor.sqlite`.

Run `codex login status` to verify authentication. Set `CONDUCTOR_LOCAL_DEMO=1`
only when an offline smoke test is needed.

Planning is read-only:

```bash
npm run conductor -- plan "Plan a durable job queue"
```

Builder tasks require interactive approval, then receive workspace-write only
inside a detached worktree:

```bash
npm run conductor -- build "Add a health-check command"
```

Builder output remains uncommitted for inspection. Conductor does not push,
merge, deploy, or force-delete a modified worktree.

Review a completed builder worktree by its builder task ID:

```bash
npm run conductor -- review <builder-task-id>
```

The reviewer starts a separate ephemeral Codex review session using the
uncommitted-change preset. It reads the worktree and persists its findings
without modifying files.

Manage builder workspaces:

```bash
npm run conductor -- workspaces
npm run conductor -- inspect <builder-task-id>
npm run conductor -- accept <builder-task-id> conductor/my-feature
npm run conductor -- discard <builder-task-id>
```

Listing and inspection are read-only. Accepting creates and checks out the named
branch inside the worktree while preserving uncommitted changes. Discarding
force-removes the selected worktree and its uncommitted changes. Both mutations
require interactive approval and are audited.

After accepting a reviewed workspace onto a branch, prepare an exact,
approval-gated draft pull-request proposal:

```bash
npm run conductor -- propose-pr <builder-task-id> main "Describe the change"
```

Conductor verifies the accepted head branch, successful linked review, and
hashed review-evidence artifact before requesting interactive approval for the
exact title and base branch. Approval produces a durable proposal record only;
it does not call GitHub, create a pull request, push, merge, or deploy.

Inspect durable task history, including tasks from earlier CLI processes:

```bash
npm run conductor -- tasks
npm run conductor -- tasks 50
npm run conductor -- show <task-id>
```

`tasks` returns the newest tasks first and accepts a limit from 1 through 200.
`show` returns the task, its saved execution when present, and ordered audit
events. It also displays the durable trace ID and task, routing, authorization,
and agent spans, plus execution outcome, latency, token use, and cost-estimation
status. Both commands are read-only.

```bash
npm run conductor -- cancel <task-id>
```

`cancel` immediately cancels pending work. Planning, approval, or running work
moves to `cancellation_requested`; Conductor prevents later lifecycle
transitions and reconciles the task as cancelled when the active agent returns.
This milestone does not forcibly terminate the Codex process, so effects may
already have occurred and are reported as such in the audit trail. Succeeded and
failed tasks are immutable.

Run the complete build-review workflow from an interactive terminal:

```bash
npm run conductor -- run "Implement the requested coding change"
```

It obtains build approval, runs the builder in a new worktree, then starts a
separate read-only review. It prints the workspace ID and explicit inspect,
accept, or discard commands without choosing a lifecycle action automatically.
After both agents succeed, Conductor writes a private JSON review-evidence
artifact under `brain/artifacts/` and prints its path and SHA-256 digest. The
bundle includes the workspace status, builder and reviewer records, audit
events, traces, metrics, and pending operator decision. It never commits,
merges, pushes, or deploys the workspace.

Add `--json` to any operational command for the complete machine-readable task,
execution, and audit envelope. The previous `--workflow`, `--build`, and related
flags remain compatible during the transition.

For safely retryable automation, add a stable idempotency key:

```bash
npm run conductor -- plan "Plan the queue" --idempotency-key planning:queue:v1
```

The first request creates and executes the task. A matching retry reuses the
same task and saved successful execution, including across process restarts. A
key cannot be rebound to different task inputs, and unfinished, failed, or
cancelled tasks are not silently rerun. Keys may contain 1–180 letters, digits,
or `. _ : / -` characters. For `run`, Conductor derives separate build and
review keys from the supplied key.

## Status

Milestone 1 now includes validated configuration, SQLite persistence, durable
audit events and results, operator task-history inspection, exact-action
interactive approvals, durable OpenTelemetry-compatible spans, and a
subscription-authenticated Codex CLI planning adapter. No autonomous write tool
execution is enabled.

Execution accounting records latency and failures for every attempted agent run.
When an agent returns normalized model usage, Conductor also stores input,
output, and total tokens. Dollar cost remains explicitly unavailable until a
provider/model pricing policy is configured; subscription usage is not assigned
a fabricated per-token price.

Shared memory is stored separately in `brain/memory.sqlite`. Ingestion requires
interactive approval and mandatory provenance:

```bash
npm run conductor -- remember operator-decision \
  "Use PostgreSQL for transactional production state"
npm run conductor -- decide docs/decisions/0018-memory-backend-evaluation.md \
  "Use PostgreSQL with pgvector as the memory baseline; keep GBrain optional"
npm run conductor -- remember incident "Temporary context" \
  --expires-at 2026-08-05T00:00:00.000Z
npm run conductor -- recall "production database"
npm run conductor -- memory-conflicts
npm run conductor -- redact-memory <memory-id> "Contains a secret"
npm run conductor -- delete-memory <memory-id> "Operator deletion request"
npm run conductor -- prune-memory
```

The task database receives only a content digest, never the knowledge text. Each
memory entry records its source, capture time, originating task, and SHA-256
content digest. Recall is read-only and returns ranked entries with their
provenance. Redaction, permanent deletion, and retention pruning are high-risk,
approval-gated tasks. Their receipts are stored with task execution and audit
evidence. Conflict discovery conservatively reports differing active values that
share one source URI.

The `decide` command stores an explicitly typed, approval-gated project
decision. Planning automatically retrieves up to five matching active decisions
with source citations. Ordinary knowledge is excluded, the original goal is not
rewritten, and the execution result lists the memory IDs supplied to the
planner.

Engineering `run` tasks persist their build and review nodes plus dependency
before execution. The command output includes the workflow ID:

```bash
npm run conductor -- workflow <workflow-id>
```

This shows each durable step, task ID, status, and dependency. In-flight lease
owners, expirations, and retry attempts are also visible. An operator can
explicitly reconcile expired running steps:

```bash
npm run conductor -- reconcile-workflow <workflow-id>
```

Reconciliation fails expired steps closed; it does not silently rerun work. Only
read-only review steps may be retried automatically, with a fresh durable task
and a maximum of three attempts. Write steps are never automatically retried
because their effects may have occurred before interruption.

Workflow steps also expose their access mode and concurrency key. Compatible
reads can execute in a bounded parallel wave; writes exclude other access to the
same resource, and a waiting writer blocks later reads from bypassing it.
Undeclared access defaults to serialized writes.

Execution budgets are configured in `config/conductor.example.json` at task,
workflow, agent, and provider scopes. Each execution atomically reserves every
applicable scope before invoking an agent. Limits currently cover execution
count, normalized tokens, and elapsed agent time. Use `conductor show <task-id>`
to inspect the durable charges and exact limits applied to a task.

Execution-count exhaustion is known before a call and blocks it immediately.
Token and duration consumption are reported only after
subscription-authenticated CLI execution, so one call may cross those limits;
subsequent calls at that scope are denied. These counters are lifetime totals
until budget windows and operator reset controls are added.

## Mission Control

Mission Control provides a read-only browser dashboard and JSON API for recent
tasks, task evidence, and workflows. Generate a temporary token and start the
loopback-only server:

```bash
export CONDUCTOR_CONTROL_TOKEN="$(openssl rand -hex 32)"
npm run mission-control
```

Then open `http://127.0.0.1:4310`, choose **Authenticate**, and enter the same
token. The dashboard shows queue counts, workflow progress, task status, traces,
usage, cost-estimation status, budgets, audit events, tasks awaiting approval,
registered artifacts, execution-derived agent health, and a notification feed
for durable attention events. The static shell contains no operational data;
`/api/*` requires the bearer token. The token is kept in browser
`sessionStorage`, which is cleared when that browser tab or session closes.

Artifact records are registered durably when Conductor creates new review
evidence. Files created before the registry migration remain on disk but are not
invented into the inventory. Agent health reflects recorded execution outcomes:
the latest failure marks an agent degraded, while a latest success or
cancellation marks it healthy. It is not yet an active process-liveness probe.

This release refuses non-loopback binds. Mutation controls use a two-phase
exact-action protocol: the first request creates a durable five-minute proposal,
and the second must reproduce its exact confirmation phrase. Mission Control
currently supports task cancellation plus workflow pause and resume. Pause stops
new scheduling, returns unclaimed ready steps to pending, and allows
already-running steps to drain. Cancellation of running work remains cooperative
because effects may already have occurred.

Retry is available only for failed or cancelled tasks explicitly marked
`retrySafe`. Confirmation creates a fresh pending task with durable lineage; it
does not invoke an agent automatically. Replay is available only for successful
tasks with a durable execution record. It records that the stored result was
re-presented without invoking an agent, creating a task, or repeating external
effects. Remote TLS termination and multi-user identity remain later slices.

Notifications are projections of durable audit events such as approval requests,
task failures, cancellations, budget denials, and completions. The current
channel is the authenticated in-app feed. Future outbound channels receive a
typed notification through a delivery-only port; they cannot execute tasks,
decide approvals, or call Mission Control controls.

Provider scorecards aggregate durable execution outcomes by provider and
capability, including success rate, latency, token use, and estimated-cost
coverage. Routing recommendations require at least five executions from two
providers for the same capability. They are advisory evidence only: Conductor
does not rewrite routing configuration or change the active policy.

An operator may stage a current candidate through Mission Control's exact
confirmation flow. Confirmation snapshots the evidence into a new durable policy
version, starting with version 2. Staged versions are explicitly inactive:
runtime routing continues to use `routing.policyVersion` and the deterministic
rules in configuration. Activation and rollback require a later, separate
approval boundary.

Activation and rollback are also separate exact-confirmation actions. Activation
changes only durable policy state; already-running processes retain their
router. A newly started CLI overlays active capability rules on the configured
baseline and records the combined policy version. Startup fails closed if an
active policy references an unavailable agent. Rollback removes the active
overlay for that capability on the next process start.

Scorecards use a rolling 30-day execution window. Routing candidates now require
at least three independent quality evaluations per provider in addition to five
recent executions. Quality scores range from 0 to 1, retain evaluator identity
and rationale, and are stored separately from provider-reported execution
results.

## Security

Read [SECURITY.md](SECURITY.md) before adding provider credentials or tools.
