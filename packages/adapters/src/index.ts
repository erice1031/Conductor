import { randomUUID } from "node:crypto";
import type {
  AgentDescriptor,
  ApprovalDecision,
  ApprovalProvider,
  ApprovalRequest,
  NewTask,
  RoutingDecision,
  Task,
  TaskCreation,
  TaskRouter,
  TaskStatus,
  TaskStore,
} from "@conductor/contracts";

export * from "./approval.js";
export * from "./codex-cli.js";
export * from "./decision-aware-agent.js";
export * from "./config.js";
export * from "./file-artifacts.js";
export * from "./git-worktree.js";
export * from "./gbrain-memory.js";
export * from "./hash-embedding.js";
export * from "./memory-agent.js";
export * from "./memory-evaluation.js";
export * from "./pull-request-agent.js";
export * from "./registered-artifacts.js";
export * from "./pgvector-memory.js";
export * from "./sqlite.js";
export * from "./sqlite-memory.js";
export * from "./task-query-agent.js";
export * from "./workspace-agent.js";
export * from "./workflow-query-agent.js";

export class InMemoryTaskStore implements TaskStore {
  readonly #tasks = new Map<string, Task>();
  readonly #now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.#now = now;
  }

  async create(input: NewTask): Promise<TaskCreation> {
    if (input.idempotencyKey !== undefined) {
      const existing = [...this.#tasks.values()].find(
        (task) => task.idempotencyKey === input.idempotencyKey,
      );
      if (existing !== undefined) {
        assertMatchingTask(existing, input);
        return { task: existing, created: false };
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
    this.#tasks.set(task.id, task);
    return { task, created: true };
  }

  async get(id: string): Promise<Task | undefined> {
    return this.#tasks.get(id);
  }

  async updateStatus(id: string, status: TaskStatus): Promise<Task> {
    const task = this.#tasks.get(id);
    if (task === undefined) {
      throw new Error(`Task not found: ${id}`);
    }
    const updated: Task = {
      ...task,
      status,
      updatedAt: this.#now().toISOString(),
    };
    this.#tasks.set(id, updated);
    return updated;
  }

  async transitionStatus(
    id: string,
    from: readonly TaskStatus[],
    to: TaskStatus,
  ): Promise<Task | undefined> {
    const task = this.#tasks.get(id);
    if (task === undefined) throw new Error(`Task not found: ${id}`);
    if (!from.includes(task.status)) return undefined;
    const updated = {
      ...task,
      status: to,
      updatedAt: this.#now().toISOString(),
    };
    this.#tasks.set(id, updated);
    return updated;
  }
}

function assertMatchingTask(task: Task, input: NewTask): void {
  const metadata = input.metadata ?? {};
  if (
    task.goal !== input.goal ||
    task.capability !== input.capability ||
    task.risk !== (input.risk ?? "low") ||
    JSON.stringify(task.metadata) !== JSON.stringify(metadata)
  ) {
    throw new Error(
      `Idempotency key '${String(input.idempotencyKey)}' is already bound to a different task.`,
    );
  }
}

export interface RoutingRule {
  readonly capability: string;
  readonly agentId: string;
  readonly priority: number;
}

export class DeterministicTaskRouter implements TaskRouter {
  readonly #rules: readonly RoutingRule[];
  readonly #policyVersion: string;

  constructor(rules: readonly RoutingRule[], policyVersion = "1") {
    this.#rules = [...rules].sort(
      (left, right) => right.priority - left.priority,
    );
    this.#policyVersion = policyVersion;
  }

  async route(
    task: Task,
    agents: readonly AgentDescriptor[],
  ): Promise<RoutingDecision> {
    const available = new Set(agents.map((agent) => agent.id));
    const rule = this.#rules.find(
      (candidate) =>
        candidate.capability === task.capability &&
        available.has(candidate.agentId),
    );
    if (rule === undefined) {
      throw new Error(`No route for capability: ${task.capability}`);
    }
    return {
      agentId: rule.agentId,
      reason: `Matched capability '${task.capability}' at priority ${rule.priority}.`,
      policyVersion: this.#policyVersion,
    };
  }
}

export class DenyByDefaultApprovalProvider implements ApprovalProvider {
  async request(_request: ApprovalRequest): Promise<ApprovalDecision> {
    return {
      approved: false,
      decidedBy: "policy:deny-by-default",
      reason: "No interactive approval provider is configured.",
      decidedAt: new Date().toISOString(),
    };
  }
}
