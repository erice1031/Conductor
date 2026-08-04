import { describe, expect, it } from "vitest";
import type {
  MemoryEntry,
  MemoryLifecycleProvider,
  Task,
} from "@conductor/contracts";
import { MemoryAgent } from "../src/memory-agent.js";

describe("MemoryAgent", () => {
  it("ingests staged content without storing it in task metadata", async () => {
    let remembered: MemoryEntry | undefined;
    const memory: MemoryLifecycleProvider = {
      remember: async (input) => {
        remembered = {
          id: "memory-1",
          kind: input.kind ?? "knowledge",
          content: input.content,
          contentSha256: "hash",
          provenance: input.provenance,
          createdAt: "2026-08-04T00:00:00.000Z",
        };
        return remembered;
      },
      search: async () => [],
      searchDecisions: async () => [],
      redact: async () => {
        throw new Error("not implemented");
      },
      delete: async () => {
        throw new Error("not implemented");
      },
      pruneExpired: async () => [],
      findContradictions: async () => [],
    };
    const agent = new MemoryAgent(
      memory,
      () => new Date("2026-08-04T00:00:00.000Z"),
    );
    const contentSha256 = agent.stage("Approved project decision");
    const task: Task = {
      id: "task-1",
      goal: "Remember approved knowledge",
      capability: "memory_remember",
      risk: "medium",
      status: "running",
      createdAt: "2026-08-04T00:00:00.000Z",
      updatedAt: "2026-08-04T00:00:00.000Z",
      metadata: { source: "operator", contentSha256 },
    };

    await agent.execute(task);

    expect(task.metadata).not.toHaveProperty("content");
    expect(remembered?.content).toBe("Approved project decision");
    expect(remembered?.provenance.taskId).toBe(task.id);
  });
});
