import { describe, expect, it, vi } from "vitest";
import {
  DenyByDefaultApprovalProvider,
  DeterministicTaskRouter,
  InMemoryTaskStore,
} from "../../adapters/src/index.js";
import type { Agent, ApprovalProvider } from "../../contracts/src/index.js";
import { Conductor, EngineeringWorkflow } from "../src/index.js";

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
    });

    const result = await new EngineeringWorkflow(conductor).run("Make change");

    expect(result.reviewTask.metadata.sourceTaskId).toBe(result.builderTask.id);
    expect(builderExecute).toHaveBeenCalledOnce();
    expect(reviewerExecute).toHaveBeenCalledOnce();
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
