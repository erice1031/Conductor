import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AuditEvent,
  AuditStore,
  AgentHealth,
  ArtifactRecord,
  ArtifactRegistry,
  BudgetCharge,
  BudgetScope,
  BudgetStore,
  ControlAction,
  ControlActionProposal,
  ControlActionStore,
  ControlActionType,
  ExecutionStore,
  ExecutionMetrics,
  ExecutionMetricsStore,
  NewTask,
  MissionControlQueryStore,
  Notification,
  ProviderScorecard,
  QualityEvaluation,
  QualityEvaluationStore,
  RegisteredArtifact,
  RoutingRecommendation,
  RoutingPolicyVersion,
  Task,
  TaskCreation,
  TaskDetails,
  TaskExecution,
  TaskQueryStore,
  TaskStatus,
  TaskStore,
  TraceSpan,
  TraceStatus,
  TraceStore,
  WorkflowAccessMode,
  WorkflowGraph,
  WorkflowStatus,
  WorkflowStep,
  WorkflowStepStatus,
  WorkflowStore,
  NewWorkflowGraph,
} from "@conductor/contracts";

interface TaskRow {
  id: string;
  idempotency_key: string | null;
  goal: string;
  capability: string;
  risk: Task["risk"];
  status: TaskStatus;
  created_at: string;
  updated_at: string;
  metadata: string;
}

interface AuditRow {
  id: string;
  task_id: string;
  initial_task_id: string | null;
  type: string;
  occurred_at: string;
  attributes: string;
}

interface ExecutionRow {
  task_id: string;
  agent_id: string;
  output: string;
  started_at: string;
  completed_at: string;
}

interface TraceRow {
  trace_id: string;
  span_id: string;
  parent_span_id: string | null;
  task_id: string;
  name: string;
  started_at: string;
  ended_at: string | null;
  status: TraceStatus;
  attributes: string;
}

interface MetricsRow {
  task_id: string;
  agent_id: string;
  outcome: ExecutionMetrics["outcome"];
  latency_ms: number;
  provider_id: string | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  estimated_cost_usd: number | null;
  cost_status: ExecutionMetrics["costStatus"];
  cost_reason: string;
  recorded_at: string;
  error: string | null;
}

interface WorkflowRow {
  id: string;
  idempotency_key: string | null;
  name: string;
  status: WorkflowStatus;
  created_at: string;
  updated_at: string;
  metadata: string;
}

interface WorkflowStepRow {
  workflow_id: string;
  key: string;
  task_id: string;
  initial_task_id: string | null;
  status: WorkflowStepStatus;
  access_mode: WorkflowAccessMode;
  concurrency_key: string;
  attempt: number;
  max_attempts: number;
  lease_owner: string | null;
  lease_expires_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ControlActionRow {
  id: string;
  type: ControlActionType;
  target_id: string;
  status: ControlAction["status"];
  requested_by: string;
  summary: string;
  confirmation_sha256: string;
  created_at: string;
  expires_at: string;
  confirmed_at: string | null;
  result_task_id: string | null;
  result_policy_version: number | null;
}

interface RoutingPolicyVersionRow {
  version: number;
  status: RoutingPolicyVersion["status"];
  capability: string;
  provider_id: string;
  agent_id: string;
  evidence: string;
  source_action_id: string;
  created_by: string;
  created_at: string;
  activated_at: string | null;
  rolled_back_at: string | null;
}

export class SqliteStore
  implements
    TaskStore,
    AuditStore,
    ExecutionStore,
    TaskQueryStore,
    TraceStore,
    ExecutionMetricsStore,
    BudgetStore,
    ArtifactRegistry,
    MissionControlQueryStore,
    ControlActionStore,
    QualityEvaluationStore,
    WorkflowStore
{
  readonly #database: DatabaseSync;
  readonly #now: () => Date;

  constructor(path: string, now: () => Date = () => new Date()) {
    mkdirSync(dirname(path), { recursive: true });
    this.#database = new DatabaseSync(path);
    this.#now = now;
    this.#database.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.#migrate();
  }

  close(): void {
    this.#database.close();
  }

  async create(input: NewTask): Promise<TaskCreation> {
    if (input.idempotencyKey !== undefined) {
      const existing = this.#database
        .prepare("SELECT * FROM tasks WHERE idempotency_key = ?")
        .get(input.idempotencyKey) as TaskRow | undefined;
      if (existing !== undefined) {
        const task = this.#toTask(existing);
        this.#assertMatchingTask(task, input);
        return { task, created: false };
      }
    }
    const timestamp = this.#now().toISOString();
    const task: Task = {
      id: randomUUID(),
      ...(input.idempotencyKey === undefined
        ? {}
        : { idempotencyKey: input.idempotencyKey }),
      goal: input.goal,
      capability: input.capability,
      risk: input.risk ?? "low",
      status: "pending",
      createdAt: timestamp,
      updatedAt: timestamp,
      metadata: input.metadata ?? {},
    };
    this.#database
      .prepare(
        `INSERT INTO tasks
          (id, idempotency_key, goal, capability, risk, status, created_at, updated_at, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        task.id,
        task.idempotencyKey ?? null,
        task.goal,
        task.capability,
        task.risk,
        task.status,
        task.createdAt,
        task.updatedAt,
        JSON.stringify(task.metadata),
      );
    return { task, created: true };
  }

  async get(id: string): Promise<Task | undefined> {
    const row = this.#database
      .prepare("SELECT * FROM tasks WHERE id = ?")
      .get(id) as TaskRow | undefined;
    return row === undefined ? undefined : this.#toTask(row);
  }

  async updateStatus(id: string, status: TaskStatus): Promise<Task> {
    const updatedAt = this.#now().toISOString();
    const result = this.#database
      .prepare("UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, updatedAt, id);
    if (result.changes !== 1) {
      throw new Error(`Task not found: ${id}`);
    }
    const task = await this.get(id);
    if (task === undefined) {
      throw new Error(`Task disappeared after update: ${id}`);
    }
    return task;
  }

  async transitionStatus(
    id: string,
    from: readonly TaskStatus[],
    to: TaskStatus,
  ): Promise<Task | undefined> {
    if (from.length === 0) throw new Error("A source status is required.");
    const placeholders = from.map(() => "?").join(", ");
    const result = this.#database
      .prepare(
        `UPDATE tasks SET status = ?, updated_at = ?
         WHERE id = ? AND status IN (${placeholders})`,
      )
      .run(to, this.#now().toISOString(), id, ...from);
    if (result.changes === 1) return await this.get(id);
    if ((await this.get(id)) === undefined)
      throw new Error(`Task not found: ${id}`);
    return undefined;
  }

  async append(
    input: Omit<AuditEvent, "id" | "occurredAt"> &
      Partial<Pick<AuditEvent, "id" | "occurredAt">>,
  ): Promise<AuditEvent> {
    const event: AuditEvent = {
      id: input.id ?? randomUUID(),
      taskId: input.taskId,
      type: input.type,
      occurredAt: input.occurredAt ?? this.#now().toISOString(),
      attributes: input.attributes,
    };
    this.#database
      .prepare(
        `INSERT INTO audit_events
          (id, task_id, type, occurred_at, attributes)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        event.id,
        event.taskId,
        event.type,
        event.occurredAt,
        JSON.stringify(event.attributes),
      );
    return event;
  }

  async list(taskId: string): Promise<readonly AuditEvent[]> {
    const rows = this.#database
      .prepare(
        "SELECT * FROM audit_events WHERE task_id = ? ORDER BY occurred_at, rowid",
      )
      .all(taskId) as unknown as AuditRow[];
    return rows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      type: row.type,
      occurredAt: row.occurred_at,
      attributes: JSON.parse(row.attributes) as Record<string, unknown>,
    }));
  }

  async save(execution: TaskExecution): Promise<void> {
    this.#database
      .prepare(
        `INSERT INTO executions
          (task_id, agent_id, output, started_at, completed_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(task_id) DO UPDATE SET
           agent_id = excluded.agent_id,
           output = excluded.output,
           started_at = excluded.started_at,
           completed_at = excluded.completed_at`,
      )
      .run(
        execution.taskId,
        execution.agentId,
        JSON.stringify(execution.output),
        execution.startedAt,
        execution.completedAt,
      );
  }

  async getExecution(taskId: string): Promise<TaskExecution | undefined> {
    const row = this.#database
      .prepare("SELECT * FROM executions WHERE task_id = ?")
      .get(taskId) as ExecutionRow | undefined;
    return row === undefined
      ? undefined
      : {
          taskId: row.task_id,
          agentId: row.agent_id,
          output: JSON.parse(row.output) as unknown,
          startedAt: row.started_at,
          completedAt: row.completed_at,
        };
  }

  async getLatestReview(
    sourceTaskId: string,
  ): Promise<{ readonly id: string; readonly status: string } | undefined> {
    const row = this.#database
      .prepare(
        `SELECT id, status FROM tasks
         WHERE capability = 'code_review'
           AND json_extract(metadata, '$.sourceTaskId') = ?
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(sourceTaskId) as { id: string; status: string } | undefined;
    return row;
  }

  async listTasks(limit: number): Promise<readonly Task[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Task history limit must be between 1 and 200.");
    }
    const rows = this.#database
      .prepare("SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?")
      .all(limit) as unknown as TaskRow[];
    return rows.map((row) => this.#toTask(row));
  }

  async listPendingApprovals(limit: number): Promise<readonly Task[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Approval queue limit must be between 1 and 200.");
    }
    const rows = this.#database
      .prepare(
        `SELECT * FROM tasks WHERE status = 'awaiting_approval'
         ORDER BY updated_at LIMIT ?`,
      )
      .all(limit) as unknown as TaskRow[];
    return rows.map((row) => this.#toTask(row));
  }

  async getTaskDetails(taskId: string): Promise<TaskDetails | undefined> {
    const task = await this.get(taskId);
    if (task === undefined) return undefined;
    const execution = await this.getExecution(taskId);
    const metrics = await this.getMetrics(taskId);
    return {
      task,
      ...(execution === undefined ? {} : { execution }),
      audit: await this.list(taskId),
      spans: await this.listSpans(taskId),
      ...(metrics === undefined ? {} : { metrics }),
      budgetCharges: await this.listBudgetCharges(taskId),
    };
  }

  async saveMetrics(metrics: ExecutionMetrics): Promise<void> {
    this.#database
      .prepare(
        `INSERT INTO execution_metrics
          (task_id, agent_id, outcome, latency_ms, provider_id, model,
           input_tokens, output_tokens, total_tokens, estimated_cost_usd,
           cost_status, cost_reason, recorded_at, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(task_id) DO UPDATE SET
           agent_id = excluded.agent_id,
           outcome = excluded.outcome,
           latency_ms = excluded.latency_ms,
           provider_id = excluded.provider_id,
           model = excluded.model,
           input_tokens = excluded.input_tokens,
           output_tokens = excluded.output_tokens,
           total_tokens = excluded.total_tokens,
           estimated_cost_usd = excluded.estimated_cost_usd,
           cost_status = excluded.cost_status,
           cost_reason = excluded.cost_reason,
           recorded_at = excluded.recorded_at,
           error = excluded.error`,
      )
      .run(
        metrics.taskId,
        metrics.agentId,
        metrics.outcome,
        metrics.latencyMs,
        metrics.providerId ?? null,
        metrics.model ?? null,
        metrics.usage?.inputTokens ?? null,
        metrics.usage?.outputTokens ?? null,
        metrics.usage?.totalTokens ?? null,
        metrics.estimatedCostUsd ?? null,
        metrics.costStatus,
        metrics.costReason,
        metrics.recordedAt,
        metrics.error ?? null,
      );
  }

  async getMetrics(taskId: string): Promise<ExecutionMetrics | undefined> {
    const row = this.#database
      .prepare("SELECT * FROM execution_metrics WHERE task_id = ?")
      .get(taskId) as unknown as MetricsRow | undefined;
    if (row === undefined) return undefined;
    const usage =
      row.input_tokens === null ||
      row.output_tokens === null ||
      row.total_tokens === null
        ? undefined
        : {
            inputTokens: row.input_tokens,
            outputTokens: row.output_tokens,
            totalTokens: row.total_tokens,
          };
    return {
      taskId: row.task_id,
      agentId: row.agent_id,
      outcome: row.outcome,
      latencyMs: row.latency_ms,
      ...(row.provider_id === null ? {} : { providerId: row.provider_id }),
      ...(row.model === null ? {} : { model: row.model }),
      ...(usage === undefined ? {} : { usage }),
      ...(row.estimated_cost_usd === null
        ? {}
        : { estimatedCostUsd: row.estimated_cost_usd }),
      costStatus: row.cost_status,
      costReason: row.cost_reason,
      recordedAt: row.recorded_at,
      ...(row.error === null ? {} : { error: row.error }),
    };
  }

  async listAgentHealth(limit: number): Promise<readonly AgentHealth[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Agent health limit must be between 1 and 200.");
    }
    const rows = this.#database
      .prepare(
        `SELECT * FROM execution_metrics
         ORDER BY recorded_at DESC, rowid DESC`,
      )
      .all() as unknown as MetricsRow[];
    const summaries = new Map<string, AgentHealth>();
    for (const row of rows) {
      const current = summaries.get(row.agent_id);
      if (current === undefined) {
        summaries.set(row.agent_id, {
          agentId: row.agent_id,
          ...(row.provider_id === null ? {} : { providerId: row.provider_id }),
          status: row.outcome === "failed" ? "degraded" : "healthy",
          executions: 1,
          succeeded: row.outcome === "succeeded" ? 1 : 0,
          failed: row.outcome === "failed" ? 1 : 0,
          cancelled: row.outcome === "cancelled" ? 1 : 0,
          lastOutcome: row.outcome,
          lastSeenAt: row.recorded_at,
        });
      } else {
        summaries.set(row.agent_id, {
          ...current,
          executions: current.executions + 1,
          succeeded: current.succeeded + (row.outcome === "succeeded" ? 1 : 0),
          failed: current.failed + (row.outcome === "failed" ? 1 : 0),
          cancelled: current.cancelled + (row.outcome === "cancelled" ? 1 : 0),
        });
      }
    }
    return [...summaries.values()].slice(0, limit);
  }

  async listNotifications(limit: number): Promise<readonly Notification[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Notification limit must be between 1 and 200.");
    }
    const rows = this.#database
      .prepare(
        `SELECT audit_events.id, audit_events.task_id, audit_events.type,
                audit_events.occurred_at, tasks.goal
         FROM audit_events
         JOIN tasks ON tasks.id = audit_events.task_id
         WHERE audit_events.type IN (
           'approval.requested',
           'budget.denied',
           'task.retry_queued',
           'task.cancelled',
           'task.failed',
           'task.succeeded'
         )
         ORDER BY audit_events.occurred_at DESC, audit_events.rowid DESC
         LIMIT ?`,
      )
      .all(limit) as unknown as {
      id: string;
      task_id: string;
      type: string;
      occurred_at: string;
      goal: string;
    }[];
    return rows.map((row) => toNotification(row));
  }

  async listProviderScorecards(
    limit: number,
  ): Promise<readonly ProviderScorecard[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Provider scorecard limit must be between 1 and 200.");
    }
    const windowStartedAt = new Date(
      this.#now().getTime() - 30 * 24 * 60 * 60 * 1_000,
    ).toISOString();
    const rows = this.#database
      .prepare(
        `SELECT execution_metrics.provider_id,
                tasks.capability,
                group_concat(DISTINCT execution_metrics.agent_id) AS agent_ids,
                COUNT(*) AS executions,
                SUM(execution_metrics.outcome = 'succeeded') AS succeeded,
                SUM(execution_metrics.outcome = 'failed') AS failed,
                SUM(execution_metrics.outcome = 'cancelled') AS cancelled,
                AVG(execution_metrics.latency_ms) AS average_latency_ms,
                COALESCE(SUM(execution_metrics.total_tokens), 0) AS total_tokens,
                SUM(execution_metrics.estimated_cost_usd IS NOT NULL) AS costed_executions,
                COALESCE(SUM(execution_metrics.estimated_cost_usd), 0) AS estimated_cost_usd,
                COALESCE(SUM(quality.quality_samples), 0) AS quality_samples,
                CASE WHEN COALESCE(SUM(quality.quality_samples), 0) = 0
                  THEN NULL
                  ELSE SUM(quality.average_quality * quality.quality_samples) /
                       SUM(quality.quality_samples)
                END AS average_quality_score,
                MAX(execution_metrics.recorded_at) AS last_seen_at
         FROM execution_metrics
         JOIN tasks ON tasks.id = execution_metrics.task_id
         LEFT JOIN (
           SELECT task_id, COUNT(*) AS quality_samples,
                  AVG(score) AS average_quality
           FROM quality_evaluations GROUP BY task_id
         ) quality ON quality.task_id = execution_metrics.task_id
         WHERE execution_metrics.provider_id IS NOT NULL
           AND execution_metrics.recorded_at >= ?
         GROUP BY execution_metrics.provider_id, tasks.capability
         ORDER BY last_seen_at DESC, execution_metrics.provider_id, tasks.capability
         LIMIT ?`,
      )
      .all(windowStartedAt, limit) as unknown as {
      provider_id: string;
      capability: string;
      agent_ids: string;
      executions: number;
      succeeded: number;
      failed: number;
      cancelled: number;
      average_latency_ms: number;
      total_tokens: number;
      costed_executions: number;
      estimated_cost_usd: number;
      quality_samples: number;
      average_quality_score: number | null;
      last_seen_at: string;
    }[];
    return rows.map((row) => ({
      providerId: row.provider_id,
      capability: row.capability,
      agentIds: row.agent_ids.split(",").sort(),
      executions: row.executions,
      succeeded: row.succeeded,
      failed: row.failed,
      cancelled: row.cancelled,
      successRate: row.succeeded / row.executions,
      averageLatencyMs: Math.round(row.average_latency_ms),
      totalTokens: row.total_tokens,
      costedExecutions: row.costed_executions,
      estimatedCostUsd: row.estimated_cost_usd,
      qualitySamples: row.quality_samples,
      ...(row.average_quality_score === null
        ? {}
        : { averageQualityScore: row.average_quality_score }),
      windowStartedAt,
      lastSeenAt: row.last_seen_at,
    }));
  }

  async saveQualityEvaluation(
    input: Omit<QualityEvaluation, "id"> & { readonly id?: string },
  ): Promise<QualityEvaluation> {
    if (
      input.evaluatorId.trim().length === 0 ||
      input.summary.trim().length === 0 ||
      !Number.isFinite(input.score) ||
      input.score < 0 ||
      input.score > 1 ||
      !Number.isFinite(Date.parse(input.recordedAt))
    ) {
      throw new Error(
        "Quality evaluation requires an evaluator, summary, ISO time, and score from 0 to 1.",
      );
    }
    if ((await this.get(input.taskId)) === undefined) {
      throw new Error(`Task not found: ${input.taskId}`);
    }
    const evaluation: QualityEvaluation = {
      id: input.id ?? randomUUID(),
      taskId: input.taskId,
      evaluatorId: input.evaluatorId,
      score: input.score,
      summary: input.summary,
      recordedAt: input.recordedAt,
    };
    this.#database
      .prepare(
        `INSERT INTO quality_evaluations
          (id, task_id, evaluator_id, score, summary, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        evaluation.id,
        evaluation.taskId,
        evaluation.evaluatorId,
        evaluation.score,
        evaluation.summary,
        evaluation.recordedAt,
      );
    return evaluation;
  }

  async listQualityEvaluations(
    taskId: string,
  ): Promise<readonly QualityEvaluation[]> {
    const rows = this.#database
      .prepare(
        `SELECT * FROM quality_evaluations
         WHERE task_id = ? ORDER BY recorded_at, rowid`,
      )
      .all(taskId) as unknown as {
      id: string;
      task_id: string;
      evaluator_id: string;
      score: number;
      summary: string;
      recorded_at: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      evaluatorId: row.evaluator_id,
      score: row.score,
      summary: row.summary,
      recordedAt: row.recorded_at,
    }));
  }

  async listRoutingRecommendations(
    limit: number,
  ): Promise<readonly RoutingRecommendation[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error(
        "Routing recommendation limit must be between 1 and 200.",
      );
    }
    const byCapability = new Map<string, ProviderScorecard[]>();
    for (const scorecard of await this.listProviderScorecards(200)) {
      const current = byCapability.get(scorecard.capability) ?? [];
      current.push(scorecard);
      byCapability.set(scorecard.capability, current);
    }
    return [...byCapability.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .slice(0, limit)
      .map(([capability, evidence]) => recommendProvider(capability, evidence));
  }

  async listRoutingPolicyVersions(
    limit: number,
  ): Promise<readonly RoutingPolicyVersion[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Routing policy limit must be between 1 and 200.");
    }
    const rows = this.#database
      .prepare(
        `SELECT * FROM routing_policy_versions
         ORDER BY version DESC LIMIT ?`,
      )
      .all(limit) as unknown as RoutingPolicyVersionRow[];
    return rows.map((row) => ({
      version: row.version,
      status: row.status,
      capability: row.capability,
      providerId: row.provider_id,
      agentId: row.agent_id,
      evidence: JSON.parse(row.evidence) as ProviderScorecard[],
      sourceActionId: row.source_action_id,
      createdBy: row.created_by,
      createdAt: row.created_at,
      ...(row.activated_at === null ? {} : { activatedAt: row.activated_at }),
      ...(row.rolled_back_at === null
        ? {}
        : { rolledBackAt: row.rolled_back_at }),
    }));
  }

  async registerArtifact(
    artifact: ArtifactRecord,
    ownerTaskId?: string,
  ): Promise<void> {
    this.#database
      .prepare(
        `INSERT INTO artifacts
          (id, owner_task_id, media_type, uri, sha256, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           owner_task_id = excluded.owner_task_id,
           media_type = excluded.media_type,
           uri = excluded.uri,
           sha256 = excluded.sha256,
           size_bytes = excluded.size_bytes,
           created_at = excluded.created_at`,
      )
      .run(
        artifact.id,
        ownerTaskId ?? null,
        artifact.mediaType,
        artifact.uri,
        artifact.sha256,
        artifact.sizeBytes,
        artifact.createdAt,
      );
  }

  async listArtifacts(limit: number): Promise<readonly RegisteredArtifact[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Artifact history limit must be between 1 and 200.");
    }
    const rows = this.#database
      .prepare("SELECT * FROM artifacts ORDER BY created_at DESC LIMIT ?")
      .all(limit) as unknown as {
      id: string;
      owner_task_id: string | null;
      media_type: string;
      uri: string;
      sha256: string;
      size_bytes: number;
      created_at: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      ...(row.owner_task_id === null ? {} : { ownerTaskId: row.owner_task_id }),
      mediaType: row.media_type,
      uri: row.uri,
      sha256: row.sha256,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at,
    }));
  }

  async proposeControlAction(
    type: ControlActionType,
    targetId: string,
    requestedBy: string,
    ttlMs = 300_000,
  ): Promise<ControlActionProposal> {
    if (
      !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,179}$/.test(targetId) ||
      requestedBy.trim().length === 0
    ) {
      throw new Error("Control action target and requester are required.");
    }
    if (!Number.isInteger(ttlMs) || ttlMs < 30_000 || ttlMs > 900_000) {
      throw new Error(
        "Control action expiry must be between 30 and 900 seconds.",
      );
    }
    await this.#assertControlTarget(type, targetId);
    const id = randomUUID();
    const created = this.#now();
    const confirmationPhrase = controlConfirmationPhrase(type, targetId);
    const summary = controlActionSummary(type, targetId);
    const action: ControlAction = {
      id,
      type,
      targetId,
      status: "proposed",
      requestedBy,
      summary,
      createdAt: created.toISOString(),
      expiresAt: new Date(created.getTime() + ttlMs).toISOString(),
    };
    this.#database
      .prepare(
        `INSERT INTO control_actions
          (id, type, target_id, status, requested_by, summary,
           confirmation_sha256, created_at, expires_at, confirmed_at)
         VALUES (?, ?, ?, 'proposed', ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        id,
        type,
        targetId,
        requestedBy,
        summary,
        sha256(confirmationPhrase),
        action.createdAt,
        action.expiresAt,
      );
    return { action, confirmationPhrase };
  }

  async confirmControlAction(
    actionId: string,
    confirmationPhrase: string,
  ): Promise<ControlAction> {
    const timestamp = this.#now().toISOString();
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const row = this.#database
        .prepare("SELECT * FROM control_actions WHERE id = ?")
        .get(actionId) as ControlActionRow | undefined;
      if (row === undefined)
        throw new Error(`Control action not found: ${actionId}`);
      if (row.status !== "proposed") {
        throw new Error(`Control action ${actionId} is already ${row.status}.`);
      }
      if (row.expires_at <= timestamp) {
        this.#database
          .prepare("UPDATE control_actions SET status = 'expired' WHERE id = ?")
          .run(actionId);
        this.#database.exec("COMMIT");
        throw new Error(`Control action ${actionId} has expired.`);
      }
      if (sha256(confirmationPhrase) !== row.confirmation_sha256) {
        throw new Error("Control action confirmation phrase does not match.");
      }
      const result = await this.#applyControlAction(
        row.id,
        row.type,
        row.target_id,
        row.requested_by,
        timestamp,
      );
      this.#database
        .prepare(
          `UPDATE control_actions
           SET status = 'confirmed', confirmed_at = ?, result_task_id = ?,
               result_policy_version = ?
           WHERE id = ?`,
        )
        .run(
          timestamp,
          result.resultTaskId ?? null,
          result.resultPolicyVersion ?? null,
          actionId,
        );
      this.#database.exec("COMMIT");
    } catch (error) {
      if (this.#database.isTransaction) this.#database.exec("ROLLBACK");
      throw error;
    }
    return (await this.#getControlAction(actionId))!;
  }

  async createWorkflow(input: NewWorkflowGraph): Promise<WorkflowGraph> {
    validateWorkflow(input);
    if (input.idempotencyKey !== undefined) {
      const existing = this.#database
        .prepare("SELECT id FROM workflows WHERE idempotency_key = ?")
        .get(input.idempotencyKey) as { id: string } | undefined;
      if (existing !== undefined) {
        const workflow = await this.getWorkflow(existing.id);
        if (workflow === undefined) {
          throw new Error("Workflow disappeared during idempotent lookup.");
        }
        assertMatchingWorkflow(workflow, input);
        return workflow;
      }
    }
    const id = randomUUID();
    const timestamp = this.#now().toISOString();
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      this.#database
        .prepare(
          `INSERT INTO workflows
            (id, idempotency_key, name, status, created_at, updated_at, metadata)
           VALUES (?, ?, ?, 'pending', ?, ?, ?)`,
        )
        .run(
          id,
          input.idempotencyKey ?? null,
          input.name,
          timestamp,
          timestamp,
          JSON.stringify(input.metadata ?? {}),
        );
      const insertStep = this.#database.prepare(
        `INSERT INTO workflow_steps
          (workflow_id, key, task_id, status, access_mode, concurrency_key,
           initial_task_id, attempt, max_attempts, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?, ?, 1, ?, ?, ?)`,
      );
      const insertDependency = this.#database.prepare(
        `INSERT INTO workflow_dependencies
          (workflow_id, step_key, depends_on_key)
         VALUES (?, ?, ?)`,
      );
      for (const step of input.steps) {
        insertStep.run(
          id,
          step.key,
          step.taskId,
          step.access ?? "write",
          step.concurrencyKey ?? "default",
          step.taskId,
          step.maxAttempts ?? 1,
          timestamp,
          timestamp,
        );
      }
      for (const step of input.steps) {
        for (const dependency of step.dependsOn ?? []) {
          insertDependency.run(id, step.key, dependency);
        }
      }
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
    return (await this.getWorkflow(id))!;
  }

  async getWorkflow(id: string): Promise<WorkflowGraph | undefined> {
    const workflow = this.#database
      .prepare("SELECT * FROM workflows WHERE id = ?")
      .get(id) as WorkflowRow | undefined;
    if (workflow === undefined) return undefined;
    const rows = this.#database
      .prepare(
        `SELECT * FROM workflow_steps
         WHERE workflow_id = ? ORDER BY rowid`,
      )
      .all(id) as unknown as WorkflowStepRow[];
    const dependencyStatement = this.#database.prepare(
      `SELECT depends_on_key FROM workflow_dependencies
       WHERE workflow_id = ? AND step_key = ? ORDER BY rowid`,
    );
    const steps = rows.map((row): WorkflowStep => ({
      key: row.key,
      taskId: row.task_id,
      initialTaskId: row.initial_task_id ?? row.task_id,
      status: row.status,
      access: row.access_mode,
      concurrencyKey: row.concurrency_key,
      attempt: row.attempt,
      maxAttempts: row.max_attempts,
      ...(row.lease_owner === null ? {} : { leaseOwner: row.lease_owner }),
      ...(row.lease_expires_at === null
        ? {}
        : { leaseExpiresAt: row.lease_expires_at }),
      dependsOn: (
        dependencyStatement.all(id, row.key) as unknown as {
          depends_on_key: string;
        }[]
      ).map((dependency) => dependency.depends_on_key),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    return {
      id: workflow.id,
      ...(workflow.idempotency_key === null
        ? {}
        : { idempotencyKey: workflow.idempotency_key }),
      name: workflow.name,
      status: workflow.status,
      steps,
      createdAt: workflow.created_at,
      updatedAt: workflow.updated_at,
      metadata: JSON.parse(workflow.metadata) as Record<string, unknown>,
    };
  }

  async listWorkflows(limit: number): Promise<readonly WorkflowGraph[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("Workflow history limit must be between 1 and 200.");
    }
    const rows = this.#database
      .prepare("SELECT id FROM workflows ORDER BY created_at DESC LIMIT ?")
      .all(limit) as unknown as { id: string }[];
    return await Promise.all(
      rows.map(async (row) => (await this.getWorkflow(row.id))!),
    );
  }

  async scheduleReadySteps(
    workflowId: string,
    limit = 20,
  ): Promise<readonly WorkflowStep[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error("Workflow scheduling limit must be between 1 and 100.");
    }
    const current = await this.getWorkflow(workflowId);
    if (current === undefined) {
      throw new Error(`Workflow not found: ${workflowId}`);
    }
    if (
      current.status === "paused" ||
      current.status === "succeeded" ||
      current.status === "failed" ||
      current.status === "cancelled"
    ) {
      return [];
    }
    const timestamp = this.#now().toISOString();
    const update = this.#database.prepare(
      `UPDATE workflow_steps SET status = 'ready', updated_at = ?
       WHERE workflow_id = ? AND key = ? AND status = 'pending'`,
    );
    const rows: {
      key: string;
      access_mode: WorkflowAccessMode;
      concurrency_key: string;
    }[] = [];
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const active = this.#database
        .prepare(
          `SELECT access_mode, concurrency_key
           FROM workflow_steps
           WHERE workflow_id = ? AND status IN ('ready', 'running')`,
        )
        .all(workflowId) as unknown as {
        access_mode: WorkflowAccessMode;
        concurrency_key: string;
      }[];
      const candidates = this.#database
        .prepare(
          `SELECT candidate.key, candidate.access_mode,
                  candidate.concurrency_key
           FROM workflow_steps candidate
           WHERE candidate.workflow_id = ?
             AND candidate.status = 'pending'
             AND NOT EXISTS (
               SELECT 1
               FROM workflow_dependencies dependency
               JOIN workflow_steps prerequisite
                 ON prerequisite.workflow_id = dependency.workflow_id
                AND prerequisite.key = dependency.depends_on_key
               WHERE dependency.workflow_id = candidate.workflow_id
                 AND dependency.step_key = candidate.key
                 AND prerequisite.status != 'succeeded'
           )
           ORDER BY candidate.rowid`,
        )
        .all(workflowId) as unknown as typeof rows;
      const locks = new Map<string, { readers: number; writer: boolean }>();
      for (const step of active) {
        const lock = locks.get(step.concurrency_key) ?? {
          readers: 0,
          writer: false,
        };
        if (step.access_mode === "write") lock.writer = true;
        else lock.readers += 1;
        locks.set(step.concurrency_key, lock);
      }
      const waitingWriter = new Set<string>();
      for (const candidate of candidates) {
        if (rows.length >= limit) break;
        const lock = locks.get(candidate.concurrency_key) ?? {
          readers: 0,
          writer: false,
        };
        if (candidate.access_mode === "write") {
          if (!lock.writer && lock.readers === 0) {
            rows.push(candidate);
            lock.writer = true;
          } else {
            waitingWriter.add(candidate.concurrency_key);
          }
        } else if (
          !lock.writer &&
          !waitingWriter.has(candidate.concurrency_key)
        ) {
          rows.push(candidate);
          lock.readers += 1;
        }
        locks.set(candidate.concurrency_key, lock);
      }
      for (const row of rows) update.run(timestamp, workflowId, row.key);
      if (rows.length > 0) {
        this.#database
          .prepare(
            `UPDATE workflows SET status = 'running', updated_at = ?
             WHERE id = ? AND status = 'pending'`,
          )
          .run(timestamp, workflowId);
      }
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
    const workflow = await this.getWorkflow(workflowId);
    return workflow!.steps.filter((step) =>
      rows.some((row) => row.key === step.key),
    );
  }

  async transitionWorkflowStep(
    workflowId: string,
    stepKey: string,
    from: readonly WorkflowStepStatus[],
    to: WorkflowStepStatus,
  ): Promise<WorkflowGraph> {
    if (from.length === 0) {
      throw new Error("A workflow step source status is required.");
    }
    const placeholders = from.map(() => "?").join(", ");
    const timestamp = this.#now().toISOString();
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const result = this.#database
        .prepare(
          `UPDATE workflow_steps
           SET status = ?, updated_at = ?,
               lease_owner = NULL, lease_expires_at = NULL
           WHERE workflow_id = ? AND key = ?
             AND status IN (${placeholders})`,
        )
        .run(to, timestamp, workflowId, stepKey, ...from);
      if (result.changes !== 1) {
        throw new Error(
          `Workflow step ${workflowId}/${stepKey} cannot transition to '${to}'.`,
        );
      }
      this.#updateWorkflowStatus(workflowId, timestamp);
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
    return (await this.getWorkflow(workflowId))!;
  }

  async claimWorkflowStep(
    workflowId: string,
    stepKey: string,
    owner: string,
    leaseMs: number,
  ): Promise<WorkflowGraph> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,179}$/.test(owner)) {
      throw new Error("Workflow lease owner is invalid.");
    }
    if (!Number.isInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 86_400_000) {
      throw new Error("Workflow lease must be between 1 second and 24 hours.");
    }
    const claimedAt = this.#now();
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const result = this.#database
        .prepare(
          `UPDATE workflow_steps
           SET status = 'running', updated_at = ?,
               lease_owner = ?, lease_expires_at = ?
           WHERE workflow_id = ? AND key = ? AND status = 'ready'`,
        )
        .run(
          claimedAt.toISOString(),
          owner,
          new Date(claimedAt.getTime() + leaseMs).toISOString(),
          workflowId,
          stepKey,
        );
      if (result.changes !== 1) {
        throw new Error(
          `Workflow step ${workflowId}/${stepKey} is not ready to claim.`,
        );
      }
      this.#updateWorkflowStatus(workflowId, claimedAt.toISOString());
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
    return (await this.getWorkflow(workflowId))!;
  }

  async reconcileWorkflow(
    workflowId: string,
    asOf = this.#now().toISOString(),
  ): Promise<WorkflowGraph> {
    if (!Number.isFinite(Date.parse(asOf))) {
      throw new Error("Workflow reconciliation time must be an ISO timestamp.");
    }
    if ((await this.getWorkflow(workflowId)) === undefined) {
      throw new Error(`Workflow not found: ${workflowId}`);
    }
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      this.#database
        .prepare(
          `UPDATE workflow_steps
           SET status = 'failed', updated_at = ?,
               lease_owner = NULL, lease_expires_at = NULL
           WHERE workflow_id = ? AND status = 'running'
             AND lease_expires_at IS NOT NULL
             AND lease_expires_at <= ?`,
        )
        .run(asOf, workflowId, asOf);
      this.#updateWorkflowStatus(workflowId, asOf);
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
    return (await this.getWorkflow(workflowId))!;
  }

  async retryReadOnlyWorkflowStep(
    workflowId: string,
    stepKey: string,
    newTaskId: string,
  ): Promise<WorkflowGraph> {
    const timestamp = this.#now().toISOString();
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const result = this.#database
        .prepare(
          `UPDATE workflow_steps
           SET task_id = ?, status = 'pending', attempt = attempt + 1,
               updated_at = ?, lease_owner = NULL, lease_expires_at = NULL
           WHERE workflow_id = ? AND key = ? AND status = 'failed'
             AND access_mode = 'read' AND attempt < max_attempts`,
        )
        .run(newTaskId, timestamp, workflowId, stepKey);
      if (result.changes !== 1) {
        throw new Error(
          `Workflow step ${workflowId}/${stepKey} is not eligible for a read-only retry.`,
        );
      }
      this.#database
        .prepare(
          `UPDATE workflows SET status = 'running', updated_at = ?
           WHERE id = ?`,
        )
        .run(timestamp, workflowId);
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
    return (await this.getWorkflow(workflowId))!;
  }

  async reserveBudget(
    taskId: string,
    scopes: readonly BudgetScope[],
  ): Promise<void> {
    if (scopes.length === 0) return;
    const unique = new Set(scopes.map((scope) => `${scope.kind}:${scope.id}`));
    if (unique.size !== scopes.length) {
      throw new Error("Budget scopes must be unique for one execution.");
    }
    const timestamp = this.#now().toISOString();
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const totals = this.#database.prepare(
        `SELECT COUNT(*) AS executions,
                COALESCE(SUM(tokens), 0) AS tokens,
                COALESCE(SUM(duration_ms), 0) AS duration_ms
         FROM budget_charges WHERE scope_kind = ? AND scope_id = ?`,
      );
      const insert = this.#database.prepare(
        `INSERT INTO budget_charges
          (task_id, scope_kind, scope_id, max_executions, max_tokens,
           max_duration_ms, tokens, duration_ms, reserved_at, settled_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, NULL)`,
      );
      for (const scope of scopes) {
        validateBudgetScope(scope);
        const used = totals.get(scope.kind, scope.id) as {
          executions: number;
          tokens: number;
          duration_ms: number;
        };
        const exhausted =
          (scope.limit.maxExecutions !== undefined &&
            used.executions >= scope.limit.maxExecutions) ||
          (scope.limit.maxTokens !== undefined &&
            used.tokens >= scope.limit.maxTokens) ||
          (scope.limit.maxDurationMs !== undefined &&
            used.duration_ms >= scope.limit.maxDurationMs);
        if (exhausted) {
          throw new Error(
            `Budget exhausted for ${scope.kind} '${scope.id}' (${used.executions} executions, ${used.tokens} tokens, ${used.duration_ms} ms).`,
          );
        }
        insert.run(
          taskId,
          scope.kind,
          scope.id,
          scope.limit.maxExecutions ?? null,
          scope.limit.maxTokens ?? null,
          scope.limit.maxDurationMs ?? null,
          timestamp,
        );
      }
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  async settleBudget(
    taskId: string,
    tokens: number,
    durationMs: number,
  ): Promise<void> {
    if (
      !Number.isInteger(tokens) ||
      tokens < 0 ||
      !Number.isInteger(durationMs) ||
      durationMs < 0
    ) {
      throw new Error(
        "Budget settlement values must be non-negative integers.",
      );
    }
    const result = this.#database
      .prepare(
        `UPDATE budget_charges
         SET tokens = ?, duration_ms = ?, settled_at = ?
         WHERE task_id = ? AND settled_at IS NULL`,
      )
      .run(tokens, durationMs, this.#now().toISOString(), taskId);
    if (result.changes === 0) {
      throw new Error(`No unsettled budget reservation for task ${taskId}.`);
    }
  }

  async listBudgetCharges(taskId: string): Promise<readonly BudgetCharge[]> {
    const rows = this.#database
      .prepare(
        `SELECT * FROM budget_charges
         WHERE task_id = ? ORDER BY scope_kind, scope_id`,
      )
      .all(taskId) as unknown as {
      task_id: string;
      scope_kind: BudgetCharge["kind"];
      scope_id: string;
      max_executions: number | null;
      max_tokens: number | null;
      max_duration_ms: number | null;
      tokens: number;
      duration_ms: number;
      reserved_at: string;
      settled_at: string | null;
    }[];
    return rows.map((row) => ({
      taskId: row.task_id,
      kind: row.scope_kind,
      scopeId: row.scope_id,
      limit: {
        ...(row.max_executions === null
          ? {}
          : { maxExecutions: row.max_executions }),
        ...(row.max_tokens === null ? {} : { maxTokens: row.max_tokens }),
        ...(row.max_duration_ms === null
          ? {}
          : { maxDurationMs: row.max_duration_ms }),
      },
      executions: 1,
      tokens: row.tokens,
      durationMs: row.duration_ms,
      reservedAt: row.reserved_at,
      ...(row.settled_at === null ? {} : { settledAt: row.settled_at }),
    }));
  }

  async startSpan(input: {
    readonly taskId: string;
    readonly name: string;
    readonly traceId?: string;
    readonly parentSpanId?: string;
    readonly attributes?: Readonly<Record<string, unknown>>;
  }): Promise<TraceSpan> {
    const span: TraceSpan = {
      traceId: input.traceId ?? randomBytes(16).toString("hex"),
      spanId: randomBytes(8).toString("hex"),
      ...(input.parentSpanId === undefined
        ? {}
        : { parentSpanId: input.parentSpanId }),
      taskId: input.taskId,
      name: input.name,
      startedAt: this.#now().toISOString(),
      status: "unset",
      attributes: input.attributes ?? {},
    };
    this.#database
      .prepare(
        `INSERT INTO trace_spans
          (trace_id, span_id, parent_span_id, task_id, name, started_at, ended_at, status, attributes)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        span.traceId,
        span.spanId,
        span.parentSpanId ?? null,
        span.taskId,
        span.name,
        span.startedAt,
        span.status,
        JSON.stringify(span.attributes),
      );
    return span;
  }

  async endSpan(
    spanId: string,
    status: Exclude<TraceStatus, "unset">,
    attributes: Readonly<Record<string, unknown>> = {},
  ): Promise<TraceSpan> {
    const result = this.#database
      .prepare(
        `UPDATE trace_spans
         SET ended_at = ?, status = ?,
             attributes = json_patch(attributes, ?)
         WHERE span_id = ? AND ended_at IS NULL`,
      )
      .run(
        this.#now().toISOString(),
        status,
        JSON.stringify(attributes),
        spanId,
      );
    if (result.changes !== 1) {
      throw new Error(`Open trace span not found: ${spanId}`);
    }
    const row = this.#database
      .prepare("SELECT * FROM trace_spans WHERE span_id = ?")
      .get(spanId) as unknown as TraceRow;
    return this.#toTraceSpan(row);
  }

  async listSpans(taskId: string): Promise<readonly TraceSpan[]> {
    const rows = this.#database
      .prepare(
        "SELECT * FROM trace_spans WHERE task_id = ? ORDER BY started_at, rowid",
      )
      .all(taskId) as unknown as TraceRow[];
    return rows.map((row) => this.#toTraceSpan(row));
  }

  #migrate(): void {
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        goal TEXT NOT NULL,
        capability TEXT NOT NULL,
        risk TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        metadata TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id),
        type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        attributes TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS executions (
        task_id TEXT PRIMARY KEY REFERENCES tasks(id),
        agent_id TEXT NOT NULL,
        output TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS audit_events_task_id
        ON audit_events(task_id, occurred_at);
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (1, datetime('now'));
    `);
    const columns = this.#database
      .prepare("PRAGMA table_info(tasks)")
      .all() as unknown as { name: string }[];
    if (!columns.some((column) => column.name === "idempotency_key")) {
      this.#database.exec("ALTER TABLE tasks ADD COLUMN idempotency_key TEXT;");
    }
    this.#database.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS tasks_idempotency_key
        ON tasks(idempotency_key) WHERE idempotency_key IS NOT NULL;
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (2, datetime('now'));
      CREATE TABLE IF NOT EXISTS trace_spans (
        trace_id TEXT NOT NULL,
        span_id TEXT PRIMARY KEY,
        parent_span_id TEXT,
        task_id TEXT NOT NULL REFERENCES tasks(id),
        name TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        status TEXT NOT NULL,
        attributes TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS trace_spans_task_id
        ON trace_spans(task_id, started_at);
      CREATE INDEX IF NOT EXISTS trace_spans_trace_id
        ON trace_spans(trace_id, started_at);
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (3, datetime('now'));
      CREATE TABLE IF NOT EXISTS execution_metrics (
        task_id TEXT PRIMARY KEY REFERENCES tasks(id),
        agent_id TEXT NOT NULL,
        outcome TEXT NOT NULL,
        latency_ms INTEGER NOT NULL,
        provider_id TEXT,
        model TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        total_tokens INTEGER,
        estimated_cost_usd REAL,
        cost_status TEXT NOT NULL,
        cost_reason TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        error TEXT
      );
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (4, datetime('now'));
      CREATE TABLE IF NOT EXISTS workflows (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT,
        name TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        metadata TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS workflows_idempotency_key
        ON workflows(idempotency_key) WHERE idempotency_key IS NOT NULL;
      CREATE TABLE IF NOT EXISTS workflow_steps (
        workflow_id TEXT NOT NULL REFERENCES workflows(id),
        key TEXT NOT NULL,
        task_id TEXT NOT NULL REFERENCES tasks(id),
        initial_task_id TEXT,
        status TEXT NOT NULL,
        access_mode TEXT NOT NULL DEFAULT 'write',
        concurrency_key TEXT NOT NULL DEFAULT 'default',
        attempt INTEGER NOT NULL DEFAULT 1,
        max_attempts INTEGER NOT NULL DEFAULT 1,
        lease_owner TEXT,
        lease_expires_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workflow_id, key),
        UNIQUE (workflow_id, task_id)
      );
      CREATE TABLE IF NOT EXISTS workflow_dependencies (
        workflow_id TEXT NOT NULL,
        step_key TEXT NOT NULL,
        depends_on_key TEXT NOT NULL,
        PRIMARY KEY (workflow_id, step_key, depends_on_key),
        FOREIGN KEY (workflow_id, step_key)
          REFERENCES workflow_steps(workflow_id, key),
        FOREIGN KEY (workflow_id, depends_on_key)
          REFERENCES workflow_steps(workflow_id, key)
      );
      CREATE INDEX IF NOT EXISTS workflow_steps_status
        ON workflow_steps(workflow_id, status);
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (5, datetime('now'));
    `);
    const workflowStepColumns = this.#database
      .prepare("PRAGMA table_info(workflow_steps)")
      .all() as unknown as { name: string }[];
    if (!workflowStepColumns.some((column) => column.name === "access_mode")) {
      this.#database.exec(
        "ALTER TABLE workflow_steps ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'write';",
      );
    }
    if (
      !workflowStepColumns.some((column) => column.name === "concurrency_key")
    ) {
      this.#database.exec(
        "ALTER TABLE workflow_steps ADD COLUMN concurrency_key TEXT NOT NULL DEFAULT 'default';",
      );
    }
    if (!workflowStepColumns.some((column) => column.name === "attempt")) {
      this.#database.exec(
        "ALTER TABLE workflow_steps ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;",
      );
    }
    if (
      !workflowStepColumns.some((column) => column.name === "initial_task_id")
    ) {
      this.#database.exec(
        "ALTER TABLE workflow_steps ADD COLUMN initial_task_id TEXT;",
      );
      this.#database.exec(
        "UPDATE workflow_steps SET initial_task_id = task_id WHERE initial_task_id IS NULL;",
      );
    }
    if (!workflowStepColumns.some((column) => column.name === "max_attempts")) {
      this.#database.exec(
        "ALTER TABLE workflow_steps ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 1;",
      );
    }
    if (!workflowStepColumns.some((column) => column.name === "lease_owner")) {
      this.#database.exec(
        "ALTER TABLE workflow_steps ADD COLUMN lease_owner TEXT;",
      );
    }
    if (
      !workflowStepColumns.some((column) => column.name === "lease_expires_at")
    ) {
      this.#database.exec(
        "ALTER TABLE workflow_steps ADD COLUMN lease_expires_at TEXT;",
      );
    }
    this.#database.exec(`
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (6, datetime('now'));
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (7, datetime('now'));
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (8, datetime('now'));
      CREATE TABLE IF NOT EXISTS budget_charges (
        task_id TEXT NOT NULL REFERENCES tasks(id),
        scope_kind TEXT NOT NULL,
        scope_id TEXT NOT NULL,
        max_executions INTEGER,
        max_tokens INTEGER,
        max_duration_ms INTEGER,
        tokens INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        reserved_at TEXT NOT NULL,
        settled_at TEXT,
        PRIMARY KEY (task_id, scope_kind, scope_id)
      );
      CREATE INDEX IF NOT EXISTS budget_charges_scope
        ON budget_charges(scope_kind, scope_id);
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (9, datetime('now'));
      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        owner_task_id TEXT REFERENCES tasks(id),
        media_type TEXT NOT NULL,
        uri TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS artifacts_created_at
        ON artifacts(created_at DESC);
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (10, datetime('now'));
      CREATE TABLE IF NOT EXISTS control_actions (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        status TEXT NOT NULL,
        requested_by TEXT NOT NULL,
        summary TEXT NOT NULL,
        confirmation_sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        confirmed_at TEXT,
        result_task_id TEXT REFERENCES tasks(id),
        result_policy_version INTEGER
      );
      CREATE INDEX IF NOT EXISTS control_actions_status
        ON control_actions(status, expires_at);
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (11, datetime('now'));
    `);
    const controlActionColumns = this.#database
      .prepare("PRAGMA table_info(control_actions)")
      .all() as unknown as { name: string }[];
    if (
      !controlActionColumns.some((column) => column.name === "result_task_id")
    ) {
      this.#database.exec(
        "ALTER TABLE control_actions ADD COLUMN result_task_id TEXT REFERENCES tasks(id);",
      );
    }
    if (
      !controlActionColumns.some(
        (column) => column.name === "result_policy_version",
      )
    ) {
      this.#database.exec(
        "ALTER TABLE control_actions ADD COLUMN result_policy_version INTEGER;",
      );
    }
    this.#database.exec(`
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (12, datetime('now'));
      CREATE TABLE IF NOT EXISTS routing_policy_versions (
        version INTEGER PRIMARY KEY,
        status TEXT NOT NULL,
        capability TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        evidence TEXT NOT NULL,
        source_action_id TEXT NOT NULL UNIQUE REFERENCES control_actions(id),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        activated_at TEXT,
        rolled_back_at TEXT
      );
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (13, datetime('now'));
    `);
    const routingPolicyColumns = this.#database
      .prepare("PRAGMA table_info(routing_policy_versions)")
      .all() as unknown as { name: string }[];
    if (
      !routingPolicyColumns.some((column) => column.name === "activated_at")
    ) {
      this.#database.exec(
        "ALTER TABLE routing_policy_versions ADD COLUMN activated_at TEXT;",
      );
    }
    if (
      !routingPolicyColumns.some((column) => column.name === "rolled_back_at")
    ) {
      this.#database.exec(
        "ALTER TABLE routing_policy_versions ADD COLUMN rolled_back_at TEXT;",
      );
    }
    this.#database.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS routing_policy_active_capability
        ON routing_policy_versions(capability) WHERE status = 'active';
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (14, datetime('now'));
      CREATE TABLE IF NOT EXISTS quality_evaluations (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id),
        evaluator_id TEXT NOT NULL,
        score REAL NOT NULL CHECK(score >= 0 AND score <= 1),
        summary TEXT NOT NULL,
        recorded_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS quality_evaluations_task
        ON quality_evaluations(task_id, recorded_at);
      INSERT OR IGNORE INTO schema_migrations(version, applied_at)
        VALUES (15, datetime('now'));
    `);
  }

  #updateWorkflowStatus(workflowId: string, timestamp: string): void {
    const statuses = this.#database
      .prepare(
        `SELECT status, COUNT(*) AS count FROM workflow_steps
         WHERE workflow_id = ? GROUP BY status`,
      )
      .all(workflowId) as unknown as {
      status: WorkflowStepStatus;
      count: number;
    }[];
    const counts = new Map(statuses.map((row) => [row.status, row.count]));
    const total = statuses.reduce((sum, row) => sum + row.count, 0);
    const workflow = this.#database
      .prepare("SELECT status FROM workflows WHERE id = ?")
      .get(workflowId) as { status: WorkflowStatus };
    const derived: WorkflowStatus =
      (counts.get("failed") ?? 0) > 0
        ? "failed"
        : total > 0 && (counts.get("succeeded") ?? 0) === total
          ? "succeeded"
          : (counts.get("cancelled") ?? 0) > 0 &&
              (counts.get("pending") ?? 0) === 0 &&
              (counts.get("ready") ?? 0) === 0 &&
              (counts.get("running") ?? 0) === 0
            ? "cancelled"
            : "running";
    const status: WorkflowStatus =
      workflow.status === "paused" && derived === "running"
        ? "paused"
        : derived;
    this.#database
      .prepare("UPDATE workflows SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, timestamp, workflowId);
  }

  async #assertControlTarget(
    type: ControlActionType,
    targetId: string,
  ): Promise<void> {
    if (
      type === "task_cancel" ||
      type === "task_retry" ||
      type === "task_replay"
    ) {
      const task = await this.get(targetId);
      if (task === undefined) throw new Error(`Task not found: ${targetId}`);
      if (
        type === "task_cancel" &&
        (task.status === "succeeded" || task.status === "failed")
      ) {
        throw new Error(
          `Task ${targetId} cannot be cancelled from terminal status '${task.status}'.`,
        );
      }
      if (
        type === "task_retry" &&
        (!["failed", "cancelled"].includes(task.status) ||
          task.metadata.retrySafe !== true)
      ) {
        throw new Error(
          `Task ${targetId} is not an explicitly retry-safe terminal task.`,
        );
      }
      if (type === "task_replay") {
        if (task.status !== "succeeded") {
          throw new Error(
            `Task ${targetId} has no successful result to replay.`,
          );
        }
        if ((await this.getExecution(targetId)) === undefined) {
          throw new Error(
            `Task ${targetId} succeeded without durable execution evidence.`,
          );
        }
      }
      return;
    }
    if (type === "routing_policy_stage") {
      const target = parseRoutingPolicyTarget(targetId);
      const recommendation = (await this.listRoutingRecommendations(200)).find(
        (candidate) => candidate.capability === target.capability,
      );
      if (
        recommendation?.status !== "candidate" ||
        recommendation.recommendedProviderId !== target.providerId ||
        recommendation.recommendedAgentId !== target.agentId
      ) {
        throw new Error(
          `Routing target ${targetId} is not the current evidence-backed candidate.`,
        );
      }
      return;
    }
    if (
      type === "routing_policy_activate" ||
      type === "routing_policy_rollback"
    ) {
      const version = parseRoutingPolicyVersion(targetId);
      const policy = this.#database
        .prepare("SELECT status FROM routing_policy_versions WHERE version = ?")
        .get(version) as { status: RoutingPolicyVersion["status"] } | undefined;
      if (policy === undefined) {
        throw new Error(`Routing policy version ${version} was not found.`);
      }
      const required = type === "routing_policy_activate" ? "staged" : "active";
      if (policy.status !== required) {
        throw new Error(
          `Routing policy version ${version} must be ${required}, not ${policy.status}.`,
        );
      }
      return;
    }
    const workflow = await this.getWorkflow(targetId);
    if (workflow === undefined)
      throw new Error(`Workflow not found: ${targetId}`);
    if (
      type === "workflow_pause" &&
      !["pending", "running"].includes(workflow.status)
    ) {
      throw new Error(
        `Workflow ${targetId} cannot be paused from '${workflow.status}'.`,
      );
    }
    if (type === "workflow_resume" && workflow.status !== "paused") {
      throw new Error(`Workflow ${targetId} is not paused.`);
    }
  }

  async #applyControlAction(
    actionId: string,
    type: ControlActionType,
    targetId: string,
    requestedBy: string,
    timestamp: string,
  ): Promise<{
    readonly resultTaskId?: string;
    readonly resultPolicyVersion?: number;
  }> {
    if (type === "task_cancel") {
      const row = this.#database
        .prepare("SELECT status FROM tasks WHERE id = ?")
        .get(targetId) as { status: TaskStatus } | undefined;
      if (row === undefined) throw new Error(`Task not found: ${targetId}`);
      if (
        row.status === "cancelled" ||
        row.status === "cancellation_requested"
      ) {
        return {};
      }
      if (row.status === "succeeded" || row.status === "failed") {
        throw new Error(
          `Task ${targetId} cannot be cancelled from terminal status '${row.status}'.`,
        );
      }
      const immediate = row.status === "pending";
      this.#database
        .prepare("UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?")
        .run(
          immediate ? "cancelled" : "cancellation_requested",
          timestamp,
          targetId,
        );
      this.#database
        .prepare(
          `INSERT INTO audit_events
            (id, task_id, type, occurred_at, attributes)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          targetId,
          immediate ? "task.cancelled" : "task.cancellation_requested",
          timestamp,
          JSON.stringify({ requestedBy, source: "mission-control" }),
        );
      return {};
    }
    if (type === "task_retry") {
      const source = this.#database
        .prepare("SELECT * FROM tasks WHERE id = ?")
        .get(targetId) as TaskRow | undefined;
      if (
        source === undefined ||
        !["failed", "cancelled"].includes(source.status)
      ) {
        throw new Error(`Task ${targetId} is not eligible to retry.`);
      }
      const metadata = JSON.parse(source.metadata) as Record<string, unknown>;
      if (metadata.retrySafe !== true) {
        throw new Error(`Task ${targetId} is not explicitly retry-safe.`);
      }
      const resultTaskId = randomUUID();
      const rootTaskId =
        typeof metadata.retryRootTaskId === "string"
          ? metadata.retryRootTaskId
          : targetId;
      const retryAttempt =
        typeof metadata.controlRetryAttempt === "number"
          ? metadata.controlRetryAttempt + 1
          : 1;
      this.#database
        .prepare(
          `INSERT INTO tasks
            (id, idempotency_key, goal, capability, risk, status,
             created_at, updated_at, metadata)
           VALUES (?, NULL, ?, ?, ?, 'pending', ?, ?, ?)`,
        )
        .run(
          resultTaskId,
          source.goal,
          source.capability,
          source.risk,
          timestamp,
          timestamp,
          JSON.stringify({
            ...metadata,
            retryOfTaskId: targetId,
            retryRootTaskId: rootTaskId,
            controlRetryAttempt: retryAttempt,
          }),
        );
      const insertAudit = this.#database.prepare(
        `INSERT INTO audit_events
          (id, task_id, type, occurred_at, attributes)
         VALUES (?, ?, ?, ?, ?)`,
      );
      insertAudit.run(
        randomUUID(),
        targetId,
        "task.retry_queued",
        timestamp,
        JSON.stringify({ requestedBy, actionId, resultTaskId }),
      );
      insertAudit.run(
        randomUUID(),
        resultTaskId,
        "task.retry_created",
        timestamp,
        JSON.stringify({
          requestedBy,
          actionId,
          retryOfTaskId: targetId,
          retryRootTaskId: rootTaskId,
          retryAttempt,
        }),
      );
      return { resultTaskId };
    }
    if (type === "task_replay") {
      const task = this.#database
        .prepare("SELECT status FROM tasks WHERE id = ?")
        .get(targetId) as { status: TaskStatus } | undefined;
      const execution = this.#database
        .prepare("SELECT task_id FROM executions WHERE task_id = ?")
        .get(targetId) as { task_id: string } | undefined;
      if (task?.status !== "succeeded" || execution === undefined) {
        throw new Error(`Task ${targetId} has no successful result to replay.`);
      }
      this.#database
        .prepare(
          `INSERT INTO audit_events
            (id, task_id, type, occurred_at, attributes)
           VALUES (?, ?, 'task.execution_replayed', ?, ?)`,
        )
        .run(
          randomUUID(),
          targetId,
          timestamp,
          JSON.stringify({
            requestedBy,
            actionId,
            source: "mission-control",
            agentInvoked: false,
          }),
        );
      return {};
    }
    if (type === "routing_policy_stage") {
      const target = parseRoutingPolicyTarget(targetId);
      const recommendation = (await this.listRoutingRecommendations(200)).find(
        (candidate) => candidate.capability === target.capability,
      );
      if (
        recommendation?.status !== "candidate" ||
        recommendation.recommendedProviderId !== target.providerId ||
        recommendation.recommendedAgentId !== target.agentId
      ) {
        throw new Error(
          `Routing target ${targetId} is no longer the evidence-backed candidate.`,
        );
      }
      const latest = this.#database
        .prepare(
          "SELECT COALESCE(MAX(version), 1) AS version FROM routing_policy_versions",
        )
        .get() as { version: number };
      const resultPolicyVersion = latest.version + 1;
      this.#database
        .prepare(
          `INSERT INTO routing_policy_versions
            (version, status, capability, provider_id, agent_id, evidence,
             source_action_id, created_by, created_at)
           VALUES (?, 'staged', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          resultPolicyVersion,
          target.capability,
          target.providerId,
          target.agentId,
          JSON.stringify(recommendation.evidence),
          actionId,
          requestedBy,
          timestamp,
        );
      return { resultPolicyVersion };
    }
    if (type === "routing_policy_activate") {
      const version = parseRoutingPolicyVersion(targetId);
      const policy = this.#database
        .prepare(
          "SELECT capability, status FROM routing_policy_versions WHERE version = ?",
        )
        .get(version) as
        | { capability: string; status: RoutingPolicyVersion["status"] }
        | undefined;
      if (policy?.status !== "staged") {
        throw new Error(
          `Routing policy version ${version} is not eligible to activate.`,
        );
      }
      this.#database
        .prepare(
          `UPDATE routing_policy_versions SET status = 'superseded'
           WHERE capability = ? AND status = 'active'`,
        )
        .run(policy.capability);
      this.#database
        .prepare(
          `UPDATE routing_policy_versions
           SET status = 'active', activated_at = ?
           WHERE version = ? AND status = 'staged'`,
        )
        .run(timestamp, version);
      return { resultPolicyVersion: version };
    }
    if (type === "routing_policy_rollback") {
      const version = parseRoutingPolicyVersion(targetId);
      const result = this.#database
        .prepare(
          `UPDATE routing_policy_versions
           SET status = 'rolled_back', rolled_back_at = ?
           WHERE version = ? AND status = 'active'`,
        )
        .run(timestamp, version);
      if (result.changes !== 1) {
        throw new Error(
          `Routing policy version ${version} is not eligible to roll back.`,
        );
      }
      return { resultPolicyVersion: version };
    }
    if (type === "workflow_pause") {
      const result = this.#database
        .prepare(
          `UPDATE workflows SET status = 'paused', updated_at = ?
           WHERE id = ? AND status IN ('pending', 'running')`,
        )
        .run(timestamp, targetId);
      if (result.changes !== 1) {
        throw new Error(`Workflow ${targetId} is not eligible to pause.`);
      }
      this.#database
        .prepare(
          `UPDATE workflow_steps SET status = 'pending', updated_at = ?
           WHERE workflow_id = ? AND status = 'ready'`,
        )
        .run(timestamp, targetId);
      return {};
    }
    const result = this.#database
      .prepare(
        `UPDATE workflows SET status = 'running', updated_at = ?
         WHERE id = ? AND status = 'paused'`,
      )
      .run(timestamp, targetId);
    if (result.changes !== 1) {
      throw new Error(`Workflow ${targetId} is not eligible to resume.`);
    }
    return {};
  }

  async #getControlAction(id: string): Promise<ControlAction | undefined> {
    const row = this.#database
      .prepare("SELECT * FROM control_actions WHERE id = ?")
      .get(id) as ControlActionRow | undefined;
    return row === undefined ? undefined : toControlAction(row);
  }

  #toTask(row: TaskRow): Task {
    return {
      id: row.id,
      ...(row.idempotency_key === null
        ? {}
        : { idempotencyKey: row.idempotency_key }),
      goal: row.goal,
      capability: row.capability,
      risk: row.risk,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      metadata: JSON.parse(row.metadata) as Record<string, unknown>,
    };
  }

  #assertMatchingTask(task: Task, input: NewTask): void {
    if (
      task.goal !== input.goal ||
      task.capability !== input.capability ||
      task.risk !== (input.risk ?? "low") ||
      JSON.stringify(task.metadata) !== JSON.stringify(input.metadata ?? {})
    ) {
      throw new Error(
        `Idempotency key '${String(input.idempotencyKey)}' is already bound to a different task.`,
      );
    }
  }

  #toTraceSpan(row: TraceRow): TraceSpan {
    return {
      traceId: row.trace_id,
      spanId: row.span_id,
      ...(row.parent_span_id === null
        ? {}
        : { parentSpanId: row.parent_span_id }),
      taskId: row.task_id,
      name: row.name,
      startedAt: row.started_at,
      ...(row.ended_at === null ? {} : { endedAt: row.ended_at }),
      status: row.status,
      attributes: JSON.parse(row.attributes) as Record<string, unknown>,
    };
  }
}

function validateBudgetScope(scope: BudgetScope): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,179}$/.test(scope.id)) {
    throw new Error(`Invalid ${scope.kind} budget scope identifier.`);
  }
  const values = [
    scope.limit.maxExecutions,
    scope.limit.maxTokens,
    scope.limit.maxDurationMs,
  ].filter((value): value is number => value !== undefined);
  if (
    values.length === 0 ||
    values.some((value) => !Number.isInteger(value) || value < 1)
  ) {
    throw new Error("Budget limits require positive integer bounds.");
  }
}

function controlConfirmationPhrase(
  type: ControlActionType,
  targetId: string,
): string {
  return `CONFIRM ${type.toUpperCase()} ${targetId}`;
}

function controlActionSummary(
  type: ControlActionType,
  targetId: string,
): string {
  switch (type) {
    case "task_cancel":
      return `Cancel task ${targetId}. Running effects may already have occurred.`;
    case "task_retry":
      return `Queue a fresh retry task for explicitly retry-safe task ${targetId}.`;
    case "task_replay":
      return `Replay stored execution evidence for task ${targetId} without invoking an agent.`;
    case "routing_policy_stage":
      return `Stage routing policy ${targetId} as a new inactive version. This does not change active routing.`;
    case "routing_policy_activate":
      return `Activate routing policy version ${targetId} for future Conductor process starts. Running processes are unchanged.`;
    case "routing_policy_rollback":
      return `Roll back routing policy version ${targetId} to the configured baseline for future process starts.`;
    case "workflow_pause":
      return `Pause workflow ${targetId} after allowing running steps to drain.`;
    case "workflow_resume":
      return `Resume dependency scheduling for workflow ${targetId}.`;
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function toControlAction(row: ControlActionRow): ControlAction {
  return {
    id: row.id,
    type: row.type,
    targetId: row.target_id,
    status: row.status,
    requestedBy: row.requested_by,
    summary: row.summary,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    ...(row.confirmed_at === null ? {} : { confirmedAt: row.confirmed_at }),
    ...(row.result_task_id === null
      ? {}
      : { resultTaskId: row.result_task_id }),
    ...(row.result_policy_version === null
      ? {}
      : { resultPolicyVersion: row.result_policy_version }),
  };
}

function parseRoutingPolicyTarget(targetId: string): {
  readonly capability: string;
  readonly providerId: string;
  readonly agentId: string;
} {
  const [capability, providerId, agentId, extra] = targetId.split("/");
  const safe = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,179}$/;
  if (
    extra !== undefined ||
    capability === undefined ||
    providerId === undefined ||
    agentId === undefined ||
    !safe.test(capability) ||
    !safe.test(providerId) ||
    !safe.test(agentId)
  ) {
    throw new Error("Routing policy target must be capability/provider/agent.");
  }
  return { capability, providerId, agentId };
}

function parseRoutingPolicyVersion(targetId: string): number {
  const version = Number(targetId);
  if (!Number.isInteger(version) || version < 2) {
    throw new Error("Routing policy version must be an integer of at least 2.");
  }
  return version;
}

function toNotification(row: {
  readonly id: string;
  readonly task_id: string;
  readonly type: string;
  readonly occurred_at: string;
  readonly goal: string;
}): Notification {
  const base = {
    id: row.id,
    sourceEventId: row.id,
    taskId: row.task_id,
    occurredAt: row.occurred_at,
  } as const;
  switch (row.type) {
    case "approval.requested":
      return {
        ...base,
        kind: "approval_required",
        severity: "warning",
        subject: "Approval required",
        message: row.goal,
      };
    case "budget.denied":
      return {
        ...base,
        kind: "budget_denied",
        severity: "critical",
        subject: "Execution budget denied",
        message: row.goal,
      };
    case "task.retry_queued":
      return {
        ...base,
        kind: "retry_queued",
        severity: "info",
        subject: "Safe retry queued",
        message: row.goal,
      };
    case "task.cancelled":
      return {
        ...base,
        kind: "task_cancelled",
        severity: "warning",
        subject: "Task cancelled",
        message: row.goal,
      };
    case "task.failed":
      return {
        ...base,
        kind: "task_failed",
        severity: "critical",
        subject: "Task failed",
        message: row.goal,
      };
    case "task.succeeded":
      return {
        ...base,
        kind: "task_succeeded",
        severity: "info",
        subject: "Task succeeded",
        message: row.goal,
      };
    default:
      throw new Error(`Unsupported notification event type: ${row.type}`);
  }
}

function recommendProvider(
  capability: string,
  scorecards: readonly ProviderScorecard[],
): RoutingRecommendation {
  const evidence = [...scorecards].sort(
    (left, right) =>
      (right.averageQualityScore ?? -1) - (left.averageQualityScore ?? -1) ||
      right.successRate - left.successRate ||
      left.averageLatencyMs - right.averageLatencyMs ||
      left.providerId.localeCompare(right.providerId),
  );
  const eligible = evidence.filter(
    (scorecard) =>
      scorecard.executions >= 5 &&
      scorecard.qualitySamples >= 3 &&
      scorecard.averageQualityScore !== undefined,
  );
  if (eligible.length < 2) {
    return {
      capability,
      status: "insufficient_evidence",
      reason:
        "At least two providers need five recent executions and three independent quality evaluations for this capability.",
      evidence,
    };
  }
  const [best, runnerUp] = eligible;
  const qualityAdvantage =
    best!.averageQualityScore! - runnerUp!.averageQualityScore!;
  const successAdvantage = best!.successRate - runnerUp!.successRate;
  const comparableQuality = qualityAdvantage >= -0.02;
  const materiallyFaster =
    comparableQuality &&
    best!.successRate >= runnerUp!.successRate - 0.02 &&
    best!.averageLatencyMs <= runnerUp!.averageLatencyMs * 0.8;
  if (
    qualityAdvantage >= 0.05 ||
    (comparableQuality && successAdvantage >= 0.1) ||
    materiallyFaster
  ) {
    if (best!.agentIds.length !== 1) {
      return {
        capability,
        status: "no_change",
        reason: `${best!.providerId} has material evidence but maps to multiple agents, so no exact routing candidate can be staged.`,
        evidence,
      };
    }
    return {
      capability,
      status: "candidate",
      recommendedProviderId: best!.providerId,
      recommendedAgentId: best!.agentIds[0]!,
      reason:
        qualityAdvantage >= 0.05
          ? `${best!.providerId} has a ${(qualityAdvantage * 100).toFixed(1)} point independent quality-score advantage over the next qualified provider.`
          : successAdvantage >= 0.1
            ? `${best!.providerId} has a ${(successAdvantage * 100).toFixed(1)} point success-rate advantage over the next qualified provider.`
            : `${best!.providerId} has comparable success and at least 20% lower average latency than the next qualified provider.`,
      evidence,
    };
  }
  return {
    capability,
    status: "no_change",
    reason:
      "No provider has a material success-rate or latency advantage in the recorded evidence.",
    evidence,
  };
}

function validateWorkflow(input: NewWorkflowGraph): void {
  if (input.name.trim().length === 0) {
    throw new Error("A workflow name is required.");
  }
  if (input.steps.length === 0) {
    throw new Error("A workflow requires at least one step.");
  }
  const keys = new Set(input.steps.map((step) => step.key));
  if (
    keys.size !== input.steps.length ||
    input.steps.some(
      (step) => !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(step.key),
    )
  ) {
    throw new Error("Workflow step keys must be unique safe identifiers.");
  }
  const taskIds = new Set(input.steps.map((step) => step.taskId));
  if (taskIds.size !== input.steps.length) {
    throw new Error("Workflow steps must reference unique tasks.");
  }
  for (const step of input.steps) {
    const concurrencyKey = step.concurrencyKey ?? "default";
    const maxAttempts = step.maxAttempts ?? 1;
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,179}$/.test(concurrencyKey)) {
      throw new Error(
        `Workflow step '${step.key}' has an invalid concurrency key.`,
      );
    }
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
      throw new Error(
        `Workflow step '${step.key}' maxAttempts must be between 1 and 10.`,
      );
    }
    if ((step.access ?? "write") === "write" && maxAttempts !== 1) {
      throw new Error(
        `Workflow write step '${step.key}' cannot be automatically retried.`,
      );
    }
    for (const dependency of step.dependsOn ?? []) {
      if (!keys.has(dependency)) {
        throw new Error(
          `Workflow step '${step.key}' has unknown dependency '${dependency}'.`,
        );
      }
      if (dependency === step.key) {
        throw new Error(`Workflow step '${step.key}' cannot depend on itself.`);
      }
    }
  }
  const dependencies = new Map(
    input.steps.map((step) => [step.key, step.dependsOn ?? []]),
  );
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (key: string): void => {
    if (visiting.has(key)) throw new Error("Workflow graph contains a cycle.");
    if (visited.has(key)) return;
    visiting.add(key);
    for (const dependency of dependencies.get(key) ?? []) visit(dependency);
    visiting.delete(key);
    visited.add(key);
  };
  for (const key of keys) visit(key);
}

function assertMatchingWorkflow(
  workflow: WorkflowGraph,
  input: NewWorkflowGraph,
): void {
  const actual = {
    name: workflow.name,
    steps: workflow.steps.map((step) => ({
      key: step.key,
      taskId: step.initialTaskId,
      access: step.access,
      concurrencyKey: step.concurrencyKey,
      maxAttempts: step.maxAttempts,
      dependsOn: step.dependsOn,
    })),
    metadata: workflow.metadata,
  };
  const expected = {
    name: input.name,
    steps: input.steps.map((step) => ({
      key: step.key,
      taskId: step.taskId,
      access: step.access ?? "write",
      concurrencyKey: step.concurrencyKey ?? "default",
      maxAttempts: step.maxAttempts ?? 1,
      dependsOn: step.dependsOn ?? [],
    })),
    metadata: input.metadata ?? {},
  };
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Idempotency key '${String(input.idempotencyKey)}' is already bound to a different workflow.`,
    );
  }
}
