export type TaskId = string;
export type AgentId = string;

export type RiskLevel = "low" | "medium" | "high" | "critical";
export type TaskStatus =
  | "pending"
  | "planning"
  | "awaiting_approval"
  | "running"
  | "cancellation_requested"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface Task {
  readonly id: TaskId;
  readonly idempotencyKey?: string;
  readonly goal: string;
  readonly capability: string;
  readonly risk: RiskLevel;
  readonly status: TaskStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface NewTask {
  readonly idempotencyKey?: string;
  readonly goal: string;
  readonly capability: string;
  readonly risk?: RiskLevel;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface TaskCreation {
  readonly task: Task;
  readonly created: boolean;
}

export type WorkflowStatus =
  "pending" | "running" | "paused" | "succeeded" | "failed" | "cancelled";
export type WorkflowStepStatus =
  "pending" | "ready" | "running" | "succeeded" | "failed" | "cancelled";
export type WorkflowAccessMode = "read" | "write";

export interface WorkflowStep {
  readonly key: string;
  readonly taskId: TaskId;
  readonly initialTaskId: TaskId;
  readonly status: WorkflowStepStatus;
  readonly access: WorkflowAccessMode;
  readonly concurrencyKey: string;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly leaseOwner?: string;
  readonly leaseExpiresAt?: string;
  readonly dependsOn: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorkflowGraph {
  readonly id: string;
  readonly idempotencyKey?: string;
  readonly name: string;
  readonly status: WorkflowStatus;
  readonly steps: readonly WorkflowStep[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface NewWorkflowGraph {
  readonly idempotencyKey?: string;
  readonly name: string;
  readonly steps: readonly {
    readonly key: string;
    readonly taskId: TaskId;
    readonly access?: WorkflowAccessMode;
    readonly concurrencyKey?: string;
    readonly maxAttempts?: number;
    readonly dependsOn?: readonly string[];
  }[];
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface WorkflowStore {
  createWorkflow(input: NewWorkflowGraph): Promise<WorkflowGraph>;
  getWorkflow(id: string): Promise<WorkflowGraph | undefined>;
  listWorkflows(limit: number): Promise<readonly WorkflowGraph[]>;
  scheduleReadySteps(
    workflowId: string,
    limit?: number,
  ): Promise<readonly WorkflowStep[]>;
  transitionWorkflowStep(
    workflowId: string,
    stepKey: string,
    from: readonly WorkflowStepStatus[],
    to: WorkflowStepStatus,
  ): Promise<WorkflowGraph>;
  claimWorkflowStep(
    workflowId: string,
    stepKey: string,
    owner: string,
    leaseMs: number,
  ): Promise<WorkflowGraph>;
  reconcileWorkflow(workflowId: string, asOf?: string): Promise<WorkflowGraph>;
  retryReadOnlyWorkflowStep(
    workflowId: string,
    stepKey: string,
    newTaskId: TaskId,
  ): Promise<WorkflowGraph>;
}

export interface TaskExecution {
  readonly taskId: TaskId;
  readonly agentId: AgentId;
  readonly output: unknown;
  readonly startedAt: string;
  readonly completedAt: string;
}

export type TraceStatus = "unset" | "ok" | "error";

export interface TraceSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly taskId: TaskId;
  readonly name: string;
  readonly startedAt: string;
  readonly endedAt?: string;
  readonly status: TraceStatus;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export interface TraceStore {
  startSpan(input: {
    readonly taskId: TaskId;
    readonly name: string;
    readonly traceId?: string;
    readonly parentSpanId?: string;
    readonly attributes?: Readonly<Record<string, unknown>>;
  }): Promise<TraceSpan>;
  endSpan(
    spanId: string,
    status: Exclude<TraceStatus, "unset">,
    attributes?: Readonly<Record<string, unknown>>,
  ): Promise<TraceSpan>;
  listSpans(taskId: TaskId): Promise<readonly TraceSpan[]>;
}

export interface ModelUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
}

export interface ModelResult {
  readonly providerId: string;
  readonly model: string;
  readonly responseId: string;
  readonly output: string;
  readonly usage: ModelUsage;
}

export interface ExecutionMetrics {
  readonly taskId: TaskId;
  readonly agentId: AgentId;
  readonly outcome: "succeeded" | "failed" | "cancelled";
  readonly latencyMs: number;
  readonly providerId?: string;
  readonly model?: string;
  readonly usage?: ModelUsage;
  readonly estimatedCostUsd?: number;
  readonly costStatus: "estimated" | "unavailable";
  readonly costReason: string;
  readonly recordedAt: string;
  readonly error?: string;
}

export interface ExecutionMetricsStore {
  saveMetrics(metrics: ExecutionMetrics): Promise<void>;
  getMetrics(taskId: TaskId): Promise<ExecutionMetrics | undefined>;
}

export type BudgetScopeKind = "task" | "workflow" | "agent" | "provider";

export interface BudgetLimit {
  readonly maxExecutions?: number | undefined;
  readonly maxTokens?: number | undefined;
  readonly maxDurationMs?: number | undefined;
}

export interface BudgetScope {
  readonly kind: BudgetScopeKind;
  readonly id: string;
  readonly limit: BudgetLimit;
}

export interface BudgetCharge {
  readonly taskId: TaskId;
  readonly kind: BudgetScopeKind;
  readonly scopeId: string;
  readonly limit: BudgetLimit;
  readonly executions: number;
  readonly tokens: number;
  readonly durationMs: number;
  readonly reservedAt: string;
  readonly settledAt?: string;
}

export interface BudgetStore {
  reserveBudget(taskId: TaskId, scopes: readonly BudgetScope[]): Promise<void>;
  settleBudget(
    taskId: TaskId,
    tokens: number,
    durationMs: number,
  ): Promise<void>;
  listBudgetCharges(taskId: TaskId): Promise<readonly BudgetCharge[]>;
}

export interface BudgetPolicy {
  readonly task?: BudgetLimit | undefined;
  readonly workflow?: BudgetLimit | undefined;
  readonly agents?: Readonly<Record<AgentId, BudgetLimit>>;
  readonly providers?: Readonly<Record<string, BudgetLimit>>;
}

export interface ArtifactRecord {
  readonly id: string;
  readonly mediaType: string;
  readonly uri: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
}

export interface ArtifactStore {
  putJson(
    id: string,
    value: unknown,
    ownerTaskId?: TaskId,
  ): Promise<ArtifactRecord>;
  get(id: string): Promise<ArtifactRecord | undefined>;
}

export interface RegisteredArtifact extends ArtifactRecord {
  readonly ownerTaskId?: TaskId;
}

export interface ArtifactRegistry {
  registerArtifact(
    artifact: ArtifactRecord,
    ownerTaskId?: TaskId,
  ): Promise<void>;
  listArtifacts(limit: number): Promise<readonly RegisteredArtifact[]>;
}

export interface AgentHealth {
  readonly agentId: AgentId;
  readonly providerId?: string;
  readonly status: "healthy" | "degraded" | "unknown";
  readonly executions: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly lastOutcome: ExecutionMetrics["outcome"];
  readonly lastSeenAt: string;
}

export interface ProviderScorecard {
  readonly providerId: string;
  readonly capability: string;
  readonly agentIds: readonly AgentId[];
  readonly executions: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly successRate: number;
  readonly averageLatencyMs: number;
  readonly totalTokens: number;
  readonly costedExecutions: number;
  readonly estimatedCostUsd: number;
  readonly qualitySamples: number;
  readonly averageQualityScore?: number;
  readonly windowStartedAt: string;
  readonly lastSeenAt: string;
}

export interface QualityEvaluation {
  readonly id: string;
  readonly taskId: TaskId;
  readonly evaluatorId: string;
  readonly score: number;
  readonly summary: string;
  readonly recordedAt: string;
}

export interface QualityEvaluationStore {
  saveQualityEvaluation(
    evaluation: Omit<QualityEvaluation, "id"> & { readonly id?: string },
  ): Promise<QualityEvaluation>;
  listQualityEvaluations(taskId: TaskId): Promise<readonly QualityEvaluation[]>;
}

export type RoutingRecommendationStatus =
  "candidate" | "insufficient_evidence" | "no_change";

export interface RoutingRecommendation {
  readonly capability: string;
  readonly status: RoutingRecommendationStatus;
  readonly recommendedProviderId?: string;
  readonly recommendedAgentId?: AgentId;
  readonly reason: string;
  readonly evidence: readonly ProviderScorecard[];
}

export interface RoutingPolicyVersion {
  readonly version: number;
  readonly status: "staged" | "active" | "superseded" | "rolled_back";
  readonly capability: string;
  readonly providerId: string;
  readonly agentId: AgentId;
  readonly evidence: readonly ProviderScorecard[];
  readonly sourceActionId: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly activatedAt?: string;
  readonly rolledBackAt?: string;
}

export interface MissionControlQueryStore {
  listPendingApprovals(limit: number): Promise<readonly Task[]>;
  listAgentHealth(limit: number): Promise<readonly AgentHealth[]>;
  listNotifications(limit: number): Promise<readonly Notification[]>;
  listProviderScorecards(limit: number): Promise<readonly ProviderScorecard[]>;
  listRoutingRecommendations(
    limit: number,
  ): Promise<readonly RoutingRecommendation[]>;
  listRoutingPolicyVersions(
    limit: number,
  ): Promise<readonly RoutingPolicyVersion[]>;
}

export type NotificationKind =
  | "approval_required"
  | "budget_denied"
  | "retry_queued"
  | "task_cancelled"
  | "task_failed"
  | "task_succeeded";
export type NotificationSeverity = "info" | "warning" | "critical";

export interface Notification {
  readonly id: string;
  readonly sourceEventId: string;
  readonly kind: NotificationKind;
  readonly severity: NotificationSeverity;
  readonly subject: string;
  readonly message: string;
  readonly taskId: TaskId;
  readonly occurredAt: string;
}

export type ControlActionType =
  | "task_cancel"
  | "task_retry"
  | "task_replay"
  | "routing_policy_stage"
  | "routing_policy_activate"
  | "routing_policy_rollback"
  | "workflow_pause"
  | "workflow_resume";
export type ControlActionStatus =
  "proposed" | "confirmed" | "expired" | "rejected";

export interface ControlAction {
  readonly id: string;
  readonly type: ControlActionType;
  readonly targetId: string;
  readonly status: ControlActionStatus;
  readonly requestedBy: string;
  readonly summary: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly confirmedAt?: string;
  readonly resultTaskId?: TaskId;
  readonly resultPolicyVersion?: number;
}

export interface ControlActionProposal {
  readonly action: ControlAction;
  readonly confirmationPhrase: string;
}

export interface ControlActionStore {
  proposeControlAction(
    type: ControlActionType,
    targetId: string,
    requestedBy: string,
    ttlMs?: number,
  ): Promise<ControlActionProposal>;
  confirmControlAction(
    actionId: string,
    confirmationPhrase: string,
  ): Promise<ControlAction>;
}

export interface AuditEvent {
  readonly id: string;
  readonly taskId: TaskId;
  readonly type: string;
  readonly occurredAt: string;
  readonly attributes: Readonly<Record<string, unknown>>;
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
  create(input: NewTask): Promise<TaskCreation>;
  get(id: TaskId): Promise<Task | undefined>;
  updateStatus(id: TaskId, status: TaskStatus): Promise<Task>;
  transitionStatus(
    id: TaskId,
    from: readonly TaskStatus[],
    to: TaskStatus,
  ): Promise<Task | undefined>;
}

export interface ExecutionStore {
  save(execution: TaskExecution): Promise<void>;
  getExecution(taskId: TaskId): Promise<TaskExecution | undefined>;
}

export interface TaskDetails {
  readonly task: Task;
  readonly execution?: TaskExecution;
  readonly audit: readonly AuditEvent[];
  readonly spans: readonly TraceSpan[];
  readonly metrics?: ExecutionMetrics;
  readonly budgetCharges: readonly BudgetCharge[];
}

export interface TaskQueryStore {
  listTasks(limit: number): Promise<readonly Task[]>;
  getTaskDetails(taskId: TaskId): Promise<TaskDetails | undefined>;
}

export interface ApprovalProvider {
  request(request: ApprovalRequest): Promise<ApprovalDecision>;
}

export interface MemoryProvenance {
  readonly source: string;
  readonly sourceUri?: string;
  readonly capturedAt: string;
  readonly taskId?: TaskId;
}

export interface MemoryEntry {
  readonly id: string;
  readonly kind: "knowledge" | "decision";
  readonly content: string;
  readonly contentSha256: string;
  readonly provenance: MemoryProvenance;
  readonly createdAt: string;
  readonly expiresAt?: string;
}

export interface NewMemoryEntry {
  readonly kind?: "knowledge" | "decision";
  readonly content: string;
  readonly provenance: MemoryProvenance;
  readonly expiresAt?: string;
}

export interface MemorySearchResult {
  readonly entry: MemoryEntry;
  readonly score: number;
}

export interface MemoryMutationReceipt {
  readonly entryId: string;
  readonly action: "redacted" | "deleted";
  readonly priorContentSha256: string;
  readonly reason: string;
  readonly occurredAt: string;
}

export interface MemoryContradictionCandidate {
  readonly sourceUri: string;
  readonly entries: readonly MemoryEntry[];
}

export interface MemoryLifecycleProvider extends MemoryProvider {
  searchDecisions(
    query: string,
    limit?: number,
  ): Promise<readonly MemorySearchResult[]>;
  redact(id: string, reason: string): Promise<MemoryMutationReceipt>;
  delete(id: string, reason: string): Promise<MemoryMutationReceipt>;
  pruneExpired(asOf?: string): Promise<readonly MemoryMutationReceipt[]>;
  findContradictions(): Promise<readonly MemoryContradictionCandidate[]>;
}

export interface MemoryProvider {
  search(query: string, limit?: number): Promise<readonly MemorySearchResult[]>;
  remember(entry: NewMemoryEntry): Promise<MemoryEntry>;
}

export interface ModelProvider {
  readonly id: string;
  invoke(input: unknown): Promise<unknown>;
}

export interface AuditStore {
  append(
    event: Omit<AuditEvent, "id" | "occurredAt"> &
      Partial<Pick<AuditEvent, "id" | "occurredAt">>,
  ): Promise<AuditEvent>;
  list(taskId: TaskId): Promise<readonly AuditEvent[]>;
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
  readonly id: string;
  deliver(notification: Notification): Promise<void>;
}

export interface WorkspaceProvider {
  create(taskId: TaskId): Promise<string>;
  dispose(taskId: TaskId): Promise<void>;
}
