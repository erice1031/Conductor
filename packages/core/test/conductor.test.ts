import { describe, expect, it, vi } from "vitest";
import {
  DenyByDefaultApprovalProvider,
  DeterministicTaskRouter,
  InMemoryTaskStore,
} from "../../adapters/src/index.js";
import type { Agent, ApprovalProvider } from "../../contracts/src/index.js";
import { Conductor } from "../src/index.js";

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
