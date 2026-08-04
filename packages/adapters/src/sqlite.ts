import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AuditEvent,
  AuditStore,
  ExecutionStore,
  ExecutionMetrics,
  ExecutionMetricsStore,
  NewTask,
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

export class SqliteStore
  implements
    TaskStore,
    AuditStore,
    ExecutionStore,
    TaskQueryStore,
    TraceStore,
    ExecutionMetricsStore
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
    `);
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
