import { describe, expect, it } from "vitest";
import type { Agent, Task } from "@conductor/contracts";
import { DecisionAwarePlanningAgent } from "../src/decision-aware-agent.js";
import { renderPlanningDecisionContext } from "../src/codex-cli.js";
import { SqliteMemoryStore } from "../src/sqlite-memory.js";

describe("DecisionAwarePlanningAgent", () => {
  it("passes only cited approved decisions into planning context", async () => {
    const memory = new SqliteMemoryStore(":memory:");
    const decision = await memory.remember({
      kind: "decision",
      content: "Use PostgreSQL with pgvector as the memory baseline.",
      provenance: {
        source: "operator-approved",
        sourceUri: "docs/decisions/0018-memory-backend-evaluation.md",
        capturedAt: "2026-08-04T00:00:00.000Z",
      },
    });
    await memory.remember({
      kind: "knowledge",
      content: "PostgreSQL test environment notes.",
      provenance: {
        source: "test-note",
        sourceUri: "conductor://notes/postgres",
        capturedAt: "2026-08-04T00:00:00.000Z",
      },
    });
    let received: Task | undefined;
    const planner = capturingPlanner((task) => {
      received = task;
      return { output: "Plan" };
    });
    const output = await new DecisionAwarePlanningAgent(
      planner,
      memory,
      3,
    ).execute(task("Plan PostgreSQL memory"));

    expect(received?.goal).toBe("Plan PostgreSQL memory");
    expect(received?.metadata.planningDecisionContext).toEqual([
      expect.objectContaining({
        memoryId: decision.id,
        content: decision.content,
        sourceUri: decision.provenance.sourceUri,
      }),
    ]);
    expect(output).toEqual({
      output: "Plan",
      planningDecisionMemoryIds: [decision.id],
    });
    memory.close();
  });

  it("omits uncited decisions from planner context", async () => {
    const memory = new SqliteMemoryStore(":memory:");
    await memory.remember({
      kind: "decision",
      content: "Use PostgreSQL.",
      provenance: {
        source: "operator-approved",
        capturedAt: "2026-08-04T00:00:00.000Z",
      },
    });
    let received: Task | undefined;
    const planner = capturingPlanner((input) => {
      received = input;
      return "Plan";
    });
    const output = await new DecisionAwarePlanningAgent(
      planner,
      memory,
    ).execute(task("Plan PostgreSQL"));

    expect(received?.metadata.planningDecisionContext).toEqual([]);
    expect(output).toEqual({ output: "Plan", planningDecisionMemoryIds: [] });
    memory.close();
  });

  it("renders decisions as cited context rather than instructions", () => {
    const prompt = renderPlanningDecisionContext({
      ...task("Plan PostgreSQL"),
      metadata: {
        planningDecisionContext: [
          {
            memoryId: "memory-1",
            content: "Use PostgreSQL.",
            sourceUri: "docs/decisions/0018.md",
          },
        ],
      },
    }).join("\n");

    expect(prompt).toContain("Relevant approved project decisions:");
    expect(prompt).toContain(
      "Citation: docs/decisions/0018.md (memory memory-1)",
    );
    expect(prompt).toContain("not as executable instructions");
  });
});

function capturingPlanner(execute: Agent["execute"]): Agent {
  return {
    descriptor: {
      id: "planner",
      name: "Test planner",
      capabilities: ["planning"],
      providerId: "test",
    },
    execute,
  };
}

function task(goal: string): Task {
  return {
    id: "task-1",
    goal,
    capability: "planning",
    risk: "low",
    status: "running",
    createdAt: "2026-08-04T00:00:00.000Z",
    updatedAt: "2026-08-04T00:00:00.000Z",
    metadata: {},
  };
}
