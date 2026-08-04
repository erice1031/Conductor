import { randomUUID } from "node:crypto";
import type {
  Agent,
  AuditStore,
  ApprovalProvider,
  BudgetPolicy,
  BudgetScope,
  BudgetStore,
  NewTask,
  RoutingDecision,
  Task,
  TaskExecution,
  ExecutionStore,
  ExecutionMetricsStore,
  ModelResult,
  TaskRouter,
  TaskStore,
  TraceSpan,
  TraceStore,
  WorkflowGraph,
  WorkflowStore,
} from "@conductor/contracts";

export interface ConductorDependencies {
  readonly agents: readonly Agent[];
  readonly approvals: ApprovalProvider;
  readonly router: TaskRouter;
  readonly tasks: TaskStore;
  readonly audit?: AuditStore;
  readonly executions?: ExecutionStore;
  readonly traces?: TraceStore;
  readonly metrics?: ExecutionMetricsStore;
  readonly budgets?: BudgetStore;
  readonly budgetPolicy?: BudgetPolicy;
  readonly now?: () => Date;
}

export class Conductor {
  readonly #agents: ReadonlyMap<string, Agent>;
  readonly #approvals: ApprovalProvider;
  readonly #router: TaskRouter;
  readonly #tasks: TaskStore;
  readonly #audit: AuditStore | undefined;
  readonly #executions: ExecutionStore | undefined;
  readonly #traces: TraceStore | undefined;
  readonly #metrics: ExecutionMetricsStore | undefined;
  readonly #budgets: BudgetStore | undefined;
  readonly #budgetPolicy: BudgetPolicy;
  readonly #now: () => Date;

  constructor(dependencies: ConductorDependencies) {
    this.#agents = new Map(
      dependencies.agents.map((agent) => [agent.descriptor.id, agent]),
    );
    this.#approvals = dependencies.approvals;
    this.#router = dependencies.router;
    this.#tasks = dependencies.tasks;
    this.#audit = dependencies.audit;
    this.#executions = dependencies.executions;
    this.#traces = dependencies.traces;
    this.#metrics = dependencies.metrics;
    this.#budgets = dependencies.budgets;
    this.#budgetPolicy = dependencies.budgetPolicy ?? {};
    if (
      dependencies.budgets === undefined &&
      (this.#budgetPolicy.task !== undefined ||
        this.#budgetPolicy.workflow !== undefined ||
        Object.keys(this.#budgetPolicy.agents ?? {}).length > 0 ||
        Object.keys(this.#budgetPolicy.providers ?? {}).length > 0)
    ) {
      throw new Error("A durable budget store is required by budget policy.");
    }
    this.#now = dependencies.now ?? (() => new Date());
  }

  createTask(input: NewTask): Promise<Task> {
    if (input.goal.trim().length === 0) {
      throw new Error("A task goal is required.");
    }
    if (
      input.idempotencyKey !== undefined &&
      !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,179}$/.test(input.idempotencyKey)
    ) {
      throw new Error(
        "An idempotency key must contain 1-180 letters, digits, or . _ : / - characters.",
      );
    }

    return this.#createTask(input);
  }

  async execute(
    taskId: string,
    context: { readonly workflowId?: string } = {},
  ): Promise<TaskExecution> {
    const task = await this.#requireTask(taskId);
    const root = await this.#traces?.startSpan({
      taskId,
      name: "conductor.task.execute",
      attributes: {
        "task.capability": task.capability,
        "task.risk": task.risk,
      },
    });
    try {
      const execution = await this.#execute(taskId, root, context);
      if (root !== undefined) {
        await this.#traces?.endSpan(root.spanId, "ok", {
          "agent.id": execution.agentId,
        });
      }
      return execution;
    } catch (error) {
      if (root !== undefined) {
        await this.#traces?.endSpan(root.spanId, "error", {
          "error.type":
            error instanceof Error ? error.constructor.name : "Unknown",
          "error.message":
            error instanceof Error ? error.message : "Unknown error",
        });
      }
      throw error;
    }
  }

  async #execute(
    taskId: string,
    root: TraceSpan | undefined,
    context: { readonly workflowId?: string },
  ): Promise<TaskExecution> {
    const task = await this.#requireTask(taskId);
    if (task.status === "succeeded") {
      const execution = await this.#executions?.getExecution(task.id);
      if (execution === undefined) {
        throw new Error(
          `Task ${task.id} succeeded without a durable execution result.`,
        );
      }
      await this.#record(task.id, "task.execution_reused");
      return execution;
    }
    if (task.status !== "pending") {
      throw new Error(
        `Task ${task.id} cannot execute from status '${task.status}'.`,
      );
    }
    await this.#record(task.id, "task.execution_requested");
    await this.#requireTransition(task.id, ["pending"], "planning");

    const route = await this.#inSpan(
      task.id,
      "conductor.task.route",
      root,
      async () =>
        await this.#router.route(
          task,
          [...this.#agents.values()].map((agent) => agent.descriptor),
        ),
    );
    await this.#record(task.id, "task.routed", {
      agentId: route.agentId,
      reason: route.reason,
      policyVersion: route.policyVersion,
    });
    const agent = this.#agents.get(route.agentId);
    if (agent === undefined) {
      throw new Error(`Router selected unknown agent: ${route.agentId}`);
    }

    await this.#inSpan(
      task.id,
      "conductor.task.authorize",
      root,
      async () => await this.#authorize(task, route),
    );
    const expectedStatus =
      task.risk === "low" ? "planning" : "awaiting_approval";
    const budgetScopes = this.#budgetScopes(task, agent, context.workflowId);
    try {
      await this.#budgets?.reserveBudget(task.id, budgetScopes);
      if (budgetScopes.length > 0) {
        await this.#record(task.id, "budget.reserved", {
          scopes: budgetScopes.map((scope) => ({
            kind: scope.kind,
            id: scope.id,
            limit: scope.limit,
          })),
        });
      }
    } catch (error) {
      await this.#requireTransition(task.id, [expectedStatus], "failed");
      await this.#record(task.id, "budget.denied", {
        reason: error instanceof Error ? error.message : "Unknown error",
      });
      throw error;
    }
    await this.#requireTransition(task.id, [expectedStatus], "running");
    const startedAt = this.#now().toISOString();
    let budgetSettled = false;

    try {
      const output = await this.#inSpan(
        task.id,
        "conductor.agent.execute",
        root,
        async () => await agent.execute(task),
        { "agent.id": agent.descriptor.id },
      );
      const completedAt = this.#now().toISOString();
      if (budgetScopes.length > 0) {
        await this.#settleBudget(task.id, output, startedAt, completedAt);
        budgetSettled = true;
      }
      const execution: TaskExecution = {
        taskId: task.id,
        agentId: agent.descriptor.id,
        output,
        startedAt,
        completedAt,
      };
      await this.#executions?.save(execution);
      const cancellation = await this.#tasks.transitionStatus(
        task.id,
        ["cancellation_requested"],
        "cancelled",
      );
      if (cancellation !== undefined) {
        await this.#saveMetrics(
          task.id,
          agent.descriptor.id,
          agent.descriptor.providerId,
          "cancelled",
          startedAt,
          completedAt,
          output,
        );
        await this.#record(task.id, "task.cancelled", {
          completedAfterRequest: true,
          effectsMayHaveOccurred: true,
        });
        throw new Error(
          `Task ${task.id} was cancelled after the agent stopped; effects may have occurred.`,
        );
      }
      await this.#saveMetrics(
        task.id,
        agent.descriptor.id,
        agent.descriptor.providerId,
        "succeeded",
        startedAt,
        completedAt,
        output,
      );
      await this.#requireTransition(task.id, ["running"], "succeeded");
      await this.#record(task.id, "task.succeeded", {
        agentId: agent.descriptor.id,
      });
      return execution;
    } catch (error) {
      if (!budgetSettled && budgetScopes.length > 0) {
        const completedAt = this.#now().toISOString();
        await this.#settleBudget(task.id, undefined, startedAt, completedAt);
      }
      const current = await this.#requireTask(task.id);
      if (current.status === "cancelled") throw error;
      if (current.status === "cancellation_requested") {
        const completedAt = this.#now().toISOString();
        await this.#saveMetrics(
          task.id,
          agent.descriptor.id,
          agent.descriptor.providerId,
          "cancelled",
          startedAt,
          completedAt,
          undefined,
          error,
        );
        await this.#requireTransition(
          task.id,
          ["cancellation_requested"],
          "cancelled",
        );
        await this.#record(task.id, "task.cancelled", {
          completedAfterRequest: true,
          effectsMayHaveOccurred: true,
        });
        throw new Error(
          `Task ${task.id} was cancelled after the agent stopped; effects may have occurred.`,
          { cause: error },
        );
      }
      const completedAt = this.#now().toISOString();
      await this.#saveMetrics(
        task.id,
        agent.descriptor.id,
        agent.descriptor.providerId,
        "failed",
        startedAt,
        completedAt,
        undefined,
        error,
      );
      await this.#requireTransition(task.id, ["running"], "failed");
      await this.#record(task.id, "task.failed", {
        error: error instanceof Error ? error.message : "Unknown error",
      });
      throw error;
    }
  }

  #budgetScopes(
    task: Task,
    agent: Agent,
    workflowId: string | undefined,
  ): readonly BudgetScope[] {
    const scopes: BudgetScope[] = [];
    if (this.#budgetPolicy.task !== undefined) {
      scopes.push({
        kind: "task",
        id: task.id,
        limit: this.#budgetPolicy.task,
      });
    }
    if (workflowId !== undefined && this.#budgetPolicy.workflow !== undefined) {
      scopes.push({
        kind: "workflow",
        id: workflowId,
        limit: this.#budgetPolicy.workflow,
      });
    }
    const agentLimit = this.#budgetPolicy.agents?.[agent.descriptor.id];
    if (agentLimit !== undefined) {
      scopes.push({
        kind: "agent",
        id: agent.descriptor.id,
        limit: agentLimit,
      });
    }
    const providerLimit =
      this.#budgetPolicy.providers?.[agent.descriptor.providerId];
    if (providerLimit !== undefined) {
      scopes.push({
        kind: "provider",
        id: agent.descriptor.providerId,
        limit: providerLimit,
      });
    }
    return scopes;
  }

  async #settleBudget(
    taskId: string,
    output: unknown,
    startedAt: string,
    completedAt: string,
  ): Promise<void> {
    if (this.#budgets === undefined) return;
    const model = asModelResult(output);
    await this.#budgets.settleBudget(
      taskId,
      model?.usage.totalTokens ?? 0,
      Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
    );
    await this.#record(taskId, "budget.settled", {
      tokens: model?.usage.totalTokens ?? 0,
      durationMs: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
    });
  }

  async cancelTask(taskId: string, requestedBy: string): Promise<Task> {
    if (requestedBy.trim().length === 0) {
      throw new Error("Cancellation requester is required.");
    }
    const task = await this.#requireTask(taskId);
    if (
      task.status === "cancelled" ||
      task.status === "cancellation_requested"
    ) {
      return task;
    }
    if (task.status === "succeeded" || task.status === "failed") {
      throw new Error(
        `Task ${task.id} cannot be cancelled from terminal status '${task.status}'.`,
      );
    }
    const immediate = task.status === "pending";
    const nextStatus = immediate ? "cancelled" : "cancellation_requested";
    const updated = await this.#tasks.transitionStatus(
      task.id,
      [task.status],
      nextStatus,
    );
    if (updated === undefined) {
      return await this.cancelTask(taskId, requestedBy);
    }
    await this.#record(
      task.id,
      immediate ? "task.cancelled" : "task.cancellation_requested",
      { requestedBy },
    );
    return updated;
  }

  async #authorize(task: Task, route: RoutingDecision): Promise<void> {
    if (task.risk === "low") {
      return;
    }

    await this.#requireTransition(task.id, ["planning"], "awaiting_approval");
    const effects = Array.isArray(task.metadata.effects)
      ? task.metadata.effects.filter(
          (effect): effect is string => typeof effect === "string",
        )
      : ["agent_execution"];
    const request = {
      taskId: task.id,
      risk: task.risk,
      summary: `${route.agentId} will execute '${task.goal}'. Effects: ${effects.join(", ")}.`,
    } as const;
    await this.#record(task.id, "approval.requested", {
      risk: task.risk,
      summary: request.summary,
    });
    const decision = await this.#approvals.request(request);
    await this.#record(task.id, "approval.decided", {
      approved: decision.approved,
      decidedBy: decision.decidedBy,
      reason: decision.reason ?? null,
      summary: request.summary,
    });

    if (!decision.approved) {
      await this.#requireTransition(
        task.id,
        ["awaiting_approval"],
        "cancelled",
      );
      throw new Error(`Task ${task.id} was not approved.`);
    }
  }

  async #requireTask(taskId: string): Promise<Task> {
    const task = await this.#tasks.get(taskId);
    if (task === undefined) {
      throw new Error(`Task not found: ${taskId}`);
    }
    return task;
  }

  async #createTask(input: NewTask): Promise<Task> {
    const creation = await this.#tasks.create(input);
    await this.#record(
      creation.task.id,
      creation.created ? "task.created" : "task.creation_reused",
      {
        capability: creation.task.capability,
        risk: creation.task.risk,
        ...(creation.task.idempotencyKey === undefined
          ? {}
          : { idempotencyKey: creation.task.idempotencyKey }),
      },
    );
    return creation.task;
  }

  async #record(
    taskId: string,
    type: string,
    attributes: Readonly<Record<string, unknown>> = {},
  ): Promise<void> {
    await this.#audit?.append({ taskId, type, attributes });
  }

  async #requireTransition(
    taskId: string,
    from: readonly Task["status"][],
    to: Task["status"],
  ): Promise<Task> {
    const updated = await this.#tasks.transitionStatus(taskId, from, to);
    if (updated !== undefined) return updated;
    const current = await this.#requireTask(taskId);
    if (
      current.status === "cancelled" ||
      current.status === "cancellation_requested"
    ) {
      throw new Error(`Task ${taskId} was cancelled.`);
    }
    throw new Error(
      `Task ${taskId} cannot transition from '${current.status}' to '${to}'.`,
    );
  }

  async #inSpan<T>(
    taskId: string,
    name: string,
    parent: TraceSpan | undefined,
    action: () => Promise<T>,
    attributes: Readonly<Record<string, unknown>> = {},
  ): Promise<T> {
    if (this.#traces === undefined || parent === undefined) {
      return await action();
    }
    const span = await this.#traces.startSpan({
      taskId,
      name,
      traceId: parent.traceId,
      parentSpanId: parent.spanId,
      attributes,
    });
    try {
      const result = await action();
      await this.#traces.endSpan(span.spanId, "ok");
      return result;
    } catch (error) {
      await this.#traces.endSpan(span.spanId, "error", {
        "error.type":
          error instanceof Error ? error.constructor.name : "Unknown",
        "error.message":
          error instanceof Error ? error.message : "Unknown error",
      });
      throw error;
    }
  }

  async #saveMetrics(
    taskId: string,
    agentId: string,
    providerId: string,
    outcome: "succeeded" | "failed" | "cancelled",
    startedAt: string,
    completedAt: string,
    output?: unknown,
    error?: unknown,
  ): Promise<void> {
    if (this.#metrics === undefined) return;
    const model = asModelResult(output);
    await this.#metrics.saveMetrics({
      taskId,
      agentId,
      providerId: model?.providerId ?? providerId,
      outcome,
      latencyMs: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
      ...(model === undefined
        ? {}
        : {
            model: model.model,
            usage: model.usage,
          }),
      costStatus: "unavailable",
      costReason:
        "No provider pricing policy is configured for this execution.",
      recordedAt: completedAt,
      ...(error instanceof Error ? { error: error.message } : {}),
    });
  }
}

function asModelResult(value: unknown): ModelResult | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const candidate = value as Partial<ModelResult>;
  const usage = candidate.usage;
  if (
    typeof candidate.providerId !== "string" ||
    typeof candidate.model !== "string" ||
    typeof usage !== "object" ||
    usage === null ||
    typeof usage.inputTokens !== "number" ||
    typeof usage.outputTokens !== "number" ||
    typeof usage.totalTokens !== "number"
  ) {
    return undefined;
  }
  return candidate as ModelResult;
}

export interface EngineeringWorkflowResult {
  readonly workflow?: WorkflowGraph;
  readonly builderTask: Task;
  readonly builderExecution: TaskExecution;
  readonly reviewTask: Task;
  readonly reviewExecution: TaskExecution;
}

export class EngineeringWorkflow {
  readonly #conductor: Conductor;
  readonly #workflows: WorkflowStore | undefined;
  readonly #leaseOwner = `engineering:${process.pid}:${randomUUID()}`;

  constructor(conductor: Conductor, workflows?: WorkflowStore) {
    this.#conductor = conductor;
    this.#workflows = workflows;
  }

  async run(
    goal: string,
    idempotencyKey?: string,
  ): Promise<EngineeringWorkflowResult> {
    const builderTask = await this.#conductor.createTask({
      ...(idempotencyKey === undefined
        ? {}
        : { idempotencyKey: `${idempotencyKey}:build` }),
      goal,
      capability: "coding",
      risk: "high",
      metadata: {
        effects: ["create_detached_worktree", "write_workspace_files"],
      },
    });
    let reviewTask = await this.#createReviewTask(
      builderTask.id,
      goal,
      idempotencyKey,
      1,
    );
    const workflow =
      this.#workflows === undefined
        ? undefined
        : await this.#workflows.createWorkflow({
            ...(idempotencyKey === undefined
              ? {}
              : { idempotencyKey: `${idempotencyKey}:workflow` }),
            name: "engineering-build-review",
            steps: [
              {
                key: "build",
                taskId: builderTask.id,
                access: "write",
                concurrencyKey: `workspace:${builderTask.id}`,
              },
              {
                key: "review",
                taskId: reviewTask.id,
                access: "read",
                concurrencyKey: `workspace:${builderTask.id}`,
                maxAttempts: 3,
                dependsOn: ["build"],
              },
            ],
            metadata: { goal },
          });
    const durableReviewStep = workflow?.steps.find(
      (step) => step.key === "review",
    );
    if (
      durableReviewStep !== undefined &&
      durableReviewStep.taskId !== reviewTask.id
    ) {
      reviewTask = await this.#createReviewTask(
        builderTask.id,
        goal,
        idempotencyKey,
        durableReviewStep.attempt,
      );
      if (reviewTask.id !== durableReviewStep.taskId) {
        throw new Error(
          "Workflow review task does not match its durable attempt.",
        );
      }
    }
    const builderExecution = await this.#executeStep(
      workflow,
      "build",
      builderTask.id,
    );
    let reviewExecution: TaskExecution | undefined;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        reviewExecution = await this.#executeStep(
          workflow,
          "review",
          reviewTask.id,
        );
        break;
      } catch (error) {
        if (
          attempt >= 3 ||
          workflow === undefined ||
          this.#workflows === undefined
        ) {
          throw error;
        }
        reviewTask = await this.#createReviewTask(
          builderTask.id,
          goal,
          idempotencyKey,
          attempt + 1,
        );
        await this.#workflows.retryReadOnlyWorkflowStep(
          workflow.id,
          "review",
          reviewTask.id,
        );
      }
    }
    if (reviewExecution === undefined) {
      throw new Error("Reviewer attempts ended without an execution.");
    }
    const completedWorkflow =
      workflow === undefined || this.#workflows === undefined
        ? undefined
        : await this.#workflows.getWorkflow(workflow.id);
    if (workflow !== undefined && completedWorkflow === undefined) {
      throw new Error(`Workflow disappeared after execution: ${workflow.id}`);
    }
    return {
      ...(completedWorkflow === undefined
        ? {}
        : { workflow: completedWorkflow }),
      builderTask,
      builderExecution,
      reviewTask,
      reviewExecution,
    };
  }

  async #createReviewTask(
    builderTaskId: string,
    goal: string,
    idempotencyKey: string | undefined,
    attempt: number,
  ): Promise<Task> {
    return await this.#conductor.createTask({
      ...(idempotencyKey === undefined
        ? {}
        : { idempotencyKey: `${idempotencyKey}:review:${attempt}` }),
      goal: `Review builder task ${builderTaskId}`,
      capability: "code_review",
      risk: "low",
      metadata: {
        sourceTaskId: builderTaskId,
        retryAttempt: attempt,
        retrySafe: true,
        effects: ["read_builder_worktree", "produce_review"],
      },
    });
  }

  async #executeStep(
    workflow: WorkflowGraph | undefined,
    stepKey: string,
    taskId: string,
  ): Promise<TaskExecution> {
    if (workflow === undefined || this.#workflows === undefined) {
      return await this.#conductor.execute(taskId, {
        ...(workflow === undefined ? {} : { workflowId: workflow.id }),
      });
    }
    let current = await this.#workflows.getWorkflow(workflow.id);
    let step = current?.steps.find((candidate) => candidate.key === stepKey);
    if (step === undefined) {
      throw new Error(`Workflow step disappeared: ${workflow.id}/${stepKey}`);
    }
    if (step.status === "succeeded") {
      return await this.#conductor.execute(taskId, {
        workflowId: workflow.id,
      });
    }
    if (step.status === "pending") {
      await this.#workflows.scheduleReadySteps(workflow.id);
      current = await this.#workflows.getWorkflow(workflow.id);
      step = current?.steps.find((candidate) => candidate.key === stepKey);
    }
    if (step?.status !== "ready") {
      throw new Error(
        `Workflow step ${workflow.id}/${stepKey} is not dependency-ready.`,
      );
    }
    await this.#workflows.claimWorkflowStep(
      workflow.id,
      stepKey,
      this.#leaseOwner,
      900_000,
    );
    try {
      const execution = await this.#conductor.execute(taskId, {
        workflowId: workflow.id,
      });
      await this.#workflows.transitionWorkflowStep(
        workflow.id,
        stepKey,
        ["running"],
        "succeeded",
      );
      return execution;
    } catch (error) {
      await this.#workflows.transitionWorkflowStep(
        workflow.id,
        stepKey,
        ["running"],
        "failed",
      );
      throw error;
    }
  }
}

export class WorkflowExecutor {
  readonly #conductor: Conductor;
  readonly #workflows: WorkflowStore;
  readonly #maxConcurrency: number;
  readonly #leaseOwner = `executor:${process.pid}:${randomUUID()}`;

  constructor(
    conductor: Conductor,
    workflows: WorkflowStore,
    maxConcurrency = 4,
  ) {
    if (
      !Number.isInteger(maxConcurrency) ||
      maxConcurrency < 1 ||
      maxConcurrency > 32
    ) {
      throw new Error("Workflow concurrency must be between 1 and 32.");
    }
    this.#conductor = conductor;
    this.#workflows = workflows;
    this.#maxConcurrency = maxConcurrency;
  }

  async run(workflowId: string): Promise<WorkflowGraph> {
    for (;;) {
      let workflow = await this.#workflows.getWorkflow(workflowId);
      if (workflow === undefined) {
        throw new Error(`Workflow not found: ${workflowId}`);
      }
      if (
        workflow.status === "paused" ||
        workflow.status === "succeeded" ||
        workflow.status === "failed" ||
        workflow.status === "cancelled"
      ) {
        return workflow;
      }
      await this.#workflows.scheduleReadySteps(
        workflowId,
        this.#maxConcurrency,
      );
      workflow = (await this.#workflows.getWorkflow(workflowId))!;
      const ready = workflow.steps
        .filter((step) => step.status === "ready")
        .slice(0, this.#maxConcurrency);
      if (ready.length === 0) {
        if (workflow.steps.some((step) => step.status === "running")) {
          throw new Error(
            `Workflow ${workflowId} has in-flight steps that require reconciliation.`,
          );
        }
        throw new Error(
          `Workflow ${workflowId} has no dependency-ready steps.`,
        );
      }
      const outcomes = await Promise.allSettled(
        ready.map(async (step) => await this.#execute(workflowId, step)),
      );
      const failure = outcomes.find(
        (outcome): outcome is PromiseRejectedResult =>
          outcome.status === "rejected",
      );
      if (failure !== undefined) throw failure.reason;
    }
  }

  async #execute(workflowId: string, step: WorkflowGraph["steps"][number]) {
    await this.#workflows.claimWorkflowStep(
      workflowId,
      step.key,
      this.#leaseOwner,
      900_000,
    );
    try {
      const execution = await this.#conductor.execute(step.taskId, {
        workflowId,
      });
      await this.#workflows.transitionWorkflowStep(
        workflowId,
        step.key,
        ["running"],
        "succeeded",
      );
      return execution;
    } catch (error) {
      await this.#workflows.transitionWorkflowStep(
        workflowId,
        step.key,
        ["running"],
        "failed",
      );
      throw error;
    }
  }
}
