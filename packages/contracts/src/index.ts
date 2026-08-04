export type TaskId = string;
export type AgentId = string;

export type RiskLevel = "low" | "medium" | "high" | "critical";
export type TaskStatus =
  | "pending"
  | "planning"
  | "awaiting_approval"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface Task {
  readonly id: TaskId;
  readonly goal: string;
  readonly capability: string;
  readonly risk: RiskLevel;
  readonly status: TaskStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface NewTask {
  readonly goal: string;
  readonly capability: string;
  readonly risk?: RiskLevel;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface TaskExecution {
  readonly taskId: TaskId;
  readonly agentId: AgentId;
  readonly output: unknown;
  readonly startedAt: string;
  readonly completedAt: string;
}

export interface AgentDescriptor {
  readonly id: AgentId;
  readonly name: string;
  readonly capabilities: readonly string[];
  readonly providerId: string;
}

export interface RoutingDecision {
  readonly agentId: AgentId;
  readonly reason: string;
  readonly policyVersion: string;
}

export interface ApprovalRequest {
  readonly taskId: TaskId;
  readonly summary: string;
  readonly risk: RiskLevel;
}

export interface ApprovalDecision {
  readonly approved: boolean;
  readonly decidedBy: string;
  readonly reason?: string;
  readonly decidedAt: string;
}

export interface Agent {
  readonly descriptor: AgentDescriptor;
  execute(task: Task): Promise<unknown>;
}

export interface TaskRouter {
  route(
    task: Task,
    agents: readonly AgentDescriptor[],
  ): Promise<RoutingDecision>;
}

export interface TaskStore {
  create(input: NewTask): Promise<Task>;
  get(id: TaskId): Promise<Task | undefined>;
  updateStatus(id: TaskId, status: TaskStatus): Promise<Task>;
}

export interface ApprovalProvider {
  request(request: ApprovalRequest): Promise<ApprovalDecision>;
}

export interface MemoryProvider {
  search(query: string, limit?: number): Promise<readonly unknown[]>;
  remember(entry: unknown): Promise<void>;
}

export interface ModelProvider {
  readonly id: string;
  invoke(input: unknown): Promise<unknown>;
}

export interface ToolProvider {
  readonly id: string;
  invoke(tool: string, input: unknown): Promise<unknown>;
}

export interface MetricsProvider {
  record(
    name: string,
    value: number,
    attributes?: Readonly<Record<string, string>>,
  ): void;
}

export interface NotificationProvider {
  notify(subject: string, message: string): Promise<void>;
}

export interface WorkspaceProvider {
  create(taskId: TaskId): Promise<string>;
  dispose(taskId: TaskId): Promise<void>;
}
