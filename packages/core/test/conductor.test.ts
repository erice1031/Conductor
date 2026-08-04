import { describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DenyByDefaultApprovalProvider,
  DeterministicTaskRouter,
  InMemoryTaskStore,
  SqliteStore,
} from "../../adapters/src/index.js";
import type {
  Agent,
  ApprovalProvider,
  ExecutionMetrics,
  TaskExecution,
} from "../../contracts/src/index.js";
import {
  Conductor,
  EngineeringWorkflow,
  WorkflowExecutor,
} from "../src/index.js";

const agent: Agent = {
  descriptor: {
    id: "planner",
    name: "Planner",
    capabilities: ["planning"],
    providerId: "test",
  },
  execute: vi.fn(async () => ({ plan: ["first", "second"] })),
};

describe("Conductor", () => {
  it("routes and executes a low-risk task", async () => {
    const tasks = new InMemoryTaskStore();
    const conductor = new Conductor({
      agents: [agent],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks,
    });
    const task = await conductor.createTask({
      goal: "Create a plan",
      capability: "planning",
    });

    const result = await conductor.execute(task.id);

    expect(result.agentId).toBe("planner");
    expect((await tasks.get(task.id))?.status).toBe("succeeded");
  });

  it("records normalized model usage and latency", async () => {
    let recorded: ExecutionMetrics | undefined;
    const conductor = new Conductor({
      agents: [
        {
          ...agent,
          execute: async () => ({
            providerId: "codex-cli",
            model: "account-default",
            responseId: "response-1",
            output: "Done",
            usage: {
              inputTokens: 100,
              outputTokens: 25,
              totalTokens: 125,
            },
          }),
        },
      ],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks: new InMemoryTaskStore(),
      metrics: {
        saveMetrics: async (metrics) => {
          recorded = metrics;
        },
        getMetrics: async () => recorded,
      },
    });
    const task = await conductor.createTask({
      goal: "Measure this",
      capability: "planning",
    });

    await conductor.execute(task.id);

    expect(recorded?.outcome).toBe("succeeded");
    expect(recorded?.usage?.totalTokens).toBe(125);
    expect(recorded?.providerId).toBe("codex-cli");
    expect(recorded?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(recorded?.costStatus).toBe("unavailable");
  });

  it("records failed execution metrics without inventing usage or cost", async () => {
    let recorded: ExecutionMetrics | undefined;
    const conductor = new Conductor({
      agents: [
        {
          ...agent,
          execute: async () => {
            throw new Error("provider unavailable");
          },
        },
      ],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks: new InMemoryTaskStore(),
      metrics: {
        saveMetrics: async (metrics) => {
          recorded = metrics;
        },
        getMetrics: async () => recorded,
      },
    });
    const task = await conductor.createTask({
      goal: "Fail visibly",
      capability: "planning",
    });

    await expect(conductor.execute(task.id)).rejects.toThrow(
      "provider unavailable",
    );

    expect(recorded?.outcome).toBe("failed");
    expect(recorded?.usage).toBeUndefined();
    expect(recorded?.estimatedCostUsd).toBeUndefined();
    expect(recorded?.error).toBe("provider unavailable");
  });

  it("enforces durable task, workflow, agent, and provider budgets", async () => {
    let now = new Date("2026-08-04T12:00:00.000Z");
    const store = new SqliteStore(":memory:", () => now);
    const execute = vi.fn(async () => {
      now = new Date("2026-08-04T12:00:02.000Z");
      return {
        providerId: "test-provider",
        model: "test-model",
        responseId: "response-1",
        output: "done",
        usage: { inputTokens: 60, outputTokens: 40, totalTokens: 100 },
      };
    });
    const conductor = new Conductor({
      agents: [
        {
          descriptor: {
            id: "planner",
            name: "Planner",
            capabilities: ["planning"],
            providerId: "test-provider",
          },
          execute,
        },
      ],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks: store,
      audit: store,
      executions: store,
      metrics: store,
      budgets: store,
      budgetPolicy: {
        task: { maxExecutions: 1, maxTokens: 200 },
        workflow: { maxExecutions: 1 },
        agents: { planner: { maxExecutions: 1 } },
        providers: { "test-provider": { maxExecutions: 1 } },
      },
      now: () => now,
    });
    const first = await conductor.createTask({
      goal: "First",
      capability: "planning",
    });
    await conductor.execute(first.id, { workflowId: "workflow-1" });
    expect(await store.listBudgetCharges(first.id)).toHaveLength(4);
    expect(
      (await store.listBudgetCharges(first.id)).every(
        (charge) => charge.tokens === 100 && charge.durationMs === 2_000,
      ),
    ).toBe(true);

    const second = await conductor.createTask({
      goal: "Second",
      capability: "planning",
    });
    await expect(
      conductor.execute(second.id, { workflowId: "workflow-1" }),
    ).rejects.toThrow("Budget exhausted for workflow 'workflow-1'");
    expect((await store.get(second.id))?.status).toBe("failed");
    expect(await store.listBudgetCharges(second.id)).toEqual([]);
    expect(execute).toHaveBeenCalledOnce();
    expect(
      (await store.list(second.id)).some(
        (event) => event.type === "budget.denied",
      ),
    ).toBe(true);
    store.close();
  });

  it("requires approval for non-low-risk work", async () => {
    const approval: ApprovalProvider = {
      request: vi.fn(async () => ({
        approved: true,
        decidedBy: "operator",
        decidedAt: new Date().toISOString(),
      })),
    };
    const conductor = new Conductor({
      agents: [agent],
      approvals: approval,
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks: new InMemoryTaskStore(),
    });
    const task = await conductor.createTask({
      goal: "Plan a deployment",
      capability: "planning",
      risk: "high",
    });

    await conductor.execute(task.id);

    expect(approval.request).toHaveBeenCalledOnce();
  });

  it("does not invoke an agent when approval is denied", async () => {
    const execute = vi.fn(async () => ({ changed: true }));
    const guardedAgent: Agent = { ...agent, execute };
    const tasks = new InMemoryTaskStore();
    const conductor = new Conductor({
      agents: [guardedAgent],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks,
    });
    const task = await conductor.createTask({
      goal: "Change files",
      capability: "planning",
      risk: "high",
    });

    await expect(conductor.execute(task.id)).rejects.toThrow("not approved");

    expect(execute).not.toHaveBeenCalled();
    expect((await tasks.get(task.id))?.status).toBe("cancelled");
  });

  it("rejects an empty goal", () => {
    const conductor = new Conductor({
      agents: [agent],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([]),
      tasks: new InMemoryTaskStore(),
    });

    expect(() =>
      conductor.createTask({ goal: " ", capability: "planning" }),
    ).toThrow("A task goal is required.");
    expect(() =>
      conductor.createTask({
        goal: "Valid goal",
        capability: "planning",
        idempotencyKey: "not valid",
      }),
    ).toThrow("An idempotency key must contain");
  });

  it("reuses a keyed task and its successful execution", async () => {
    const execute = vi.fn(async () => ({ plan: ["once"] }));
    const executions = new Map<string, TaskExecution>();
    const tasks = new InMemoryTaskStore();
    const conductor = new Conductor({
      agents: [{ ...agent, execute }],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks,
      executions: {
        save: async (execution) => {
          executions.set(execution.taskId, execution);
        },
        getExecution: async (taskId) => executions.get(taskId),
      },
    });
    const input = {
      goal: "Create one plan",
      capability: "planning",
      idempotencyKey: "plan-once",
    } as const;

    const firstTask = await conductor.createTask(input);
    const firstExecution = await conductor.execute(firstTask.id);
    const secondTask = await conductor.createTask(input);
    const secondExecution = await conductor.execute(secondTask.id);

    expect(secondTask.id).toBe(firstTask.id);
    expect(secondExecution).toEqual(firstExecution);
    expect(execute).toHaveBeenCalledOnce();
  });

  it("rejects reuse of a key with a different task", async () => {
    const conductor = new Conductor({
      agents: [agent],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([]),
      tasks: new InMemoryTaskStore(),
    });
    await conductor.createTask({
      goal: "First",
      capability: "planning",
      idempotencyKey: "same-key",
    });

    await expect(
      conductor.createTask({
        goal: "Second",
        capability: "planning",
        idempotencyKey: "same-key",
      }),
    ).rejects.toThrow("already bound to a different task");
  });

  it("cancels pending work immediately and keeps cancellation idempotent", async () => {
    const tasks = new InMemoryTaskStore();
    const conductor = new Conductor({
      agents: [agent],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([]),
      tasks,
    });
    const task = await conductor.createTask({
      goal: "Do not start",
      capability: "planning",
    });

    expect((await conductor.cancelTask(task.id, "operator")).status).toBe(
      "cancelled",
    );
    expect((await conductor.cancelTask(task.id, "operator")).status).toBe(
      "cancelled",
    );
    await expect(conductor.execute(task.id)).rejects.toThrow(
      "cannot execute from status 'cancelled'",
    );
  });

  it("durably requests cancellation while an agent is running", async () => {
    let finish: (() => void) | undefined;
    const stopped = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const execute = vi.fn(async () => {
      await stopped;
      return { effects: ["possible"] };
    });
    const tasks = new InMemoryTaskStore();
    const conductor = new Conductor({
      agents: [{ ...agent, execute }],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks,
    });
    const task = await conductor.createTask({
      goal: "Long task",
      capability: "planning",
    });
    const execution = conductor.execute(task.id);
    await vi.waitFor(() => expect(execute).toHaveBeenCalledOnce());

    expect((await conductor.cancelTask(task.id, "operator")).status).toBe(
      "cancellation_requested",
    );
    finish?.();

    await expect(execution).rejects.toThrow("effects may have occurred");
    expect((await tasks.get(task.id))?.status).toBe("cancelled");
  });

  it("does not cancel completed work", async () => {
    const tasks = new InMemoryTaskStore();
    const conductor = new Conductor({
      agents: [agent],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "planning", agentId: "planner", priority: 100 },
      ]),
      tasks,
    });
    const task = await conductor.createTask({
      goal: "Finish",
      capability: "planning",
    });
    await conductor.execute(task.id);

    await expect(conductor.cancelTask(task.id, "operator")).rejects.toThrow(
      "terminal status 'succeeded'",
    );
  });
});

describe("EngineeringWorkflow", () => {
  const approval: ApprovalProvider = {
    request: async () => ({
      approved: true,
      decidedBy: "operator",
      decidedAt: new Date().toISOString(),
    }),
  };

  it("reviews only after the builder succeeds", async () => {
    const builderExecute = vi.fn(async () => ({ workspace: "task" }));
    const reviewerExecute = vi.fn(async () => ({ findings: [] }));
    const executions = new Map<string, TaskExecution>();
    const conductor = new Conductor({
      agents: [
        {
          descriptor: {
            id: "builder",
            name: "Builder",
            capabilities: ["coding"],
            providerId: "test",
          },
          execute: builderExecute,
        },
        {
          descriptor: {
            id: "reviewer",
            name: "Reviewer",
            capabilities: ["code_review"],
            providerId: "test",
          },
          execute: reviewerExecute,
        },
      ],
      approvals: approval,
      router: new DeterministicTaskRouter([
        { capability: "coding", agentId: "builder", priority: 100 },
        { capability: "code_review", agentId: "reviewer", priority: 100 },
      ]),
      tasks: new InMemoryTaskStore(),
      executions: {
        save: async (execution) => {
          executions.set(execution.taskId, execution);
        },
        getExecution: async (taskId) => executions.get(taskId),
      },
    });

    const workflow = new EngineeringWorkflow(conductor);
    const result = await workflow.run("Make change", "workflow-once");
    const replay = await workflow.run("Make change", "workflow-once");

    expect(result.reviewTask.metadata.sourceTaskId).toBe(result.builderTask.id);
    expect(replay.builderTask.id).toBe(result.builderTask.id);
    expect(replay.reviewTask.id).toBe(result.reviewTask.id);
    expect(builderExecute).toHaveBeenCalledOnce();
    expect(reviewerExecute).toHaveBeenCalledOnce();
  });

  it("persists the build-review graph before dependency execution", async () => {
    const store = new SqliteStore(
      join(mkdtempSync(join(tmpdir(), "conductor-graph-")), "state.sqlite"),
    );
    const builderExecute = vi.fn(async () => ({ workspace: "task" }));
    const reviewerExecute = vi.fn(async () => ({ findings: [] }));
    const conductor = new Conductor({
      agents: [
        {
          descriptor: {
            id: "builder",
            name: "Builder",
            capabilities: ["coding"],
            providerId: "test",
          },
          execute: builderExecute,
        },
        {
          descriptor: {
            id: "reviewer",
            name: "Reviewer",
            capabilities: ["code_review"],
            providerId: "test",
          },
          execute: reviewerExecute,
        },
      ],
      approvals: approval,
      router: new DeterministicTaskRouter([
        { capability: "coding", agentId: "builder", priority: 100 },
        { capability: "code_review", agentId: "reviewer", priority: 100 },
      ]),
      tasks: store,
      executions: store,
    });

    const runner = new EngineeringWorkflow(conductor, store);
    const result = await runner.run("Durable graph", "durable-graph");
    const replay = await runner.run("Durable graph", "durable-graph");

    expect(result.workflow?.status).toBe("succeeded");
    expect(result.workflow?.steps.map((step) => step.key)).toEqual([
      "build",
      "review",
    ]);
    expect(result.workflow?.steps[1]?.dependsOn).toEqual(["build"]);
    expect(replay.workflow?.id).toBe(result.workflow?.id);
    expect(builderExecute).toHaveBeenCalledOnce();
    expect(reviewerExecute).toHaveBeenCalledOnce();
    store.close();
  });

  it("retries failed read-only reviews up to the durable attempt limit", async () => {
    const store = new SqliteStore(":memory:");
    const builderExecute = vi.fn(async () => ({ workspace: "task" }));
    const reviewerExecute = vi
      .fn()
      .mockRejectedValueOnce(new Error("review transport failed"))
      .mockRejectedValueOnce(new Error("review transport failed again"))
      .mockResolvedValueOnce({ findings: [] });
    const conductor = new Conductor({
      agents: [
        {
          descriptor: {
            id: "builder",
            name: "Builder",
            capabilities: ["coding"],
            providerId: "test",
          },
          execute: builderExecute,
        },
        {
          descriptor: {
            id: "reviewer",
            name: "Reviewer",
            capabilities: ["code_review"],
            providerId: "test",
          },
          execute: reviewerExecute,
        },
      ],
      approvals: approval,
      router: new DeterministicTaskRouter([
        { capability: "coding", agentId: "builder", priority: 100 },
        { capability: "code_review", agentId: "reviewer", priority: 100 },
      ]),
      tasks: store,
      executions: store,
    });

    const runner = new EngineeringWorkflow(conductor, store);
    const result = await runner.run("Retry review", "review-retry");
    const replay = await runner.run("Retry review", "review-retry");

    expect(result.workflow?.status).toBe("succeeded");
    expect(result.workflow?.steps[1]).toMatchObject({
      status: "succeeded",
      attempt: 3,
      maxAttempts: 3,
      taskId: result.reviewTask.id,
    });
    expect(result.reviewTask.metadata.retryAttempt).toBe(3);
    expect(replay.workflow?.id).toBe(result.workflow?.id);
    expect(replay.reviewTask.id).toBe(result.reviewTask.id);
    expect(builderExecute).toHaveBeenCalledOnce();
    expect(reviewerExecute).toHaveBeenCalledTimes(3);
    store.close();
  });

  it("does not create a review when build approval is denied", async () => {
    const execute = vi.fn(async () => ({}));
    const conductor = new Conductor({
      agents: [
        {
          descriptor: {
            id: "builder",
            name: "Builder",
            capabilities: ["coding"],
            providerId: "test",
          },
          execute,
        },
      ],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "coding", agentId: "builder", priority: 100 },
      ]),
      tasks: new InMemoryTaskStore(),
    });

    await expect(
      new EngineeringWorkflow(conductor).run("Denied change"),
    ).rejects.toThrow("not approved");
    expect(execute).not.toHaveBeenCalled();
  });

  it("does not review a failed build", async () => {
    const reviewerExecute = vi.fn(async () => ({}));
    const conductor = new Conductor({
      agents: [
        {
          descriptor: {
            id: "builder",
            name: "Builder",
            capabilities: ["coding"],
            providerId: "test",
          },
          execute: async () => {
            throw new Error("build failed");
          },
        },
        {
          descriptor: {
            id: "reviewer",
            name: "Reviewer",
            capabilities: ["code_review"],
            providerId: "test",
          },
          execute: reviewerExecute,
        },
      ],
      approvals: approval,
      router: new DeterministicTaskRouter([
        { capability: "coding", agentId: "builder", priority: 100 },
        { capability: "code_review", agentId: "reviewer", priority: 100 },
      ]),
      tasks: new InMemoryTaskStore(),
    });

    await expect(
      new EngineeringWorkflow(conductor).run("Failing change"),
    ).rejects.toThrow("build failed");
    expect(reviewerExecute).not.toHaveBeenCalled();
  });
});

describe("WorkflowExecutor", () => {
  it("runs compatible reads in parallel and the writer afterward", async () => {
    const store = new SqliteStore(":memory:");
    let activeReaders = 0;
    let maximumReaders = 0;
    const events: string[] = [];
    let releaseReads: (() => void) | undefined;
    const readsReleased = new Promise<void>((resolve) => {
      releaseReads = resolve;
    });
    const reader: Agent = {
      descriptor: {
        id: "reader",
        name: "Reader",
        capabilities: ["read"],
        providerId: "test",
      },
      execute: async (task) => {
        activeReaders += 1;
        maximumReaders = Math.max(maximumReaders, activeReaders);
        events.push(`start:${task.goal}`);
        if (activeReaders === 2) releaseReads?.();
        await readsReleased;
        events.push(`end:${task.goal}`);
        activeReaders -= 1;
        return {};
      },
    };
    const writer: Agent = {
      descriptor: {
        id: "writer",
        name: "Writer",
        capabilities: ["write"],
        providerId: "test",
      },
      execute: async () => {
        events.push("start:write");
        expect(activeReaders).toBe(0);
        return {};
      },
    };
    const conductor = new Conductor({
      agents: [reader, writer],
      approvals: new DenyByDefaultApprovalProvider(),
      router: new DeterministicTaskRouter([
        { capability: "read", agentId: "reader", priority: 100 },
        { capability: "write", agentId: "writer", priority: 100 },
      ]),
      tasks: store,
      executions: store,
    });
    const first = await conductor.createTask({
      goal: "read-one",
      capability: "read",
    });
    const second = await conductor.createTask({
      goal: "read-two",
      capability: "read",
    });
    const write = await conductor.createTask({
      goal: "write",
      capability: "write",
    });
    const workflow = await store.createWorkflow({
      name: "parallel-reads-serialized-write",
      steps: [
        {
          key: "read-one",
          taskId: first.id,
          access: "read",
          concurrencyKey: "repository",
        },
        {
          key: "read-two",
          taskId: second.id,
          access: "read",
          concurrencyKey: "repository",
        },
        {
          key: "write",
          taskId: write.id,
          access: "write",
          concurrencyKey: "repository",
        },
      ],
    });

    const completed = await new WorkflowExecutor(conductor, store, 4).run(
      workflow.id,
    );

    expect(completed.status).toBe("succeeded");
    expect(maximumReaders).toBe(2);
    expect(events.indexOf("start:write")).toBeGreaterThan(
      events.indexOf("end:read-one"),
    );
    expect(events.indexOf("start:write")).toBeGreaterThan(
      events.indexOf("end:read-two"),
    );
    store.close();
  });
});
