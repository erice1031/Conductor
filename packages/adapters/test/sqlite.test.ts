import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteStore } from "../src/sqlite.js";

describe("SqliteStore", () => {
  it("persists tasks and ordered audit events", async () => {
    const directory = mkdtempSync(join(tmpdir(), "conductor-test-"));
    const path = join(directory, "state.sqlite");
    const store = new SqliteStore(path);
    const task = await store.create({
      goal: "Persist this task",
      capability: "planning",
    });
    await store.append({
      taskId: task.id,
      type: "task.created",
      attributes: { capability: "planning" },
    });
    await store.save({
      taskId: task.id,
      agentId: "planner",
      output: { plan: ["one"] },
      startedAt: "2026-08-04T00:00:00.000Z",
      completedAt: "2026-08-04T00:00:01.000Z",
    });
    store.close();

    const reopened = new SqliteStore(path);
    expect((await reopened.get(task.id))?.goal).toBe("Persist this task");
    expect((await reopened.list(task.id)).map((event) => event.type)).toEqual([
      "task.created",
    ]);
    expect((await reopened.getExecution(task.id))?.output).toEqual({
      plan: ["one"],
    });
    expect((await reopened.listTasks(10)).map((item) => item.id)).toContain(
      task.id,
    );
    const details = await reopened.getTaskDetails(task.id);
    expect(details?.task.goal).toBe("Persist this task");
    expect(details?.execution?.agentId).toBe("planner");
    expect(details?.audit.map((event) => event.type)).toEqual(["task.created"]);
    await expect(reopened.listTasks(0)).rejects.toThrow(
      "Task history limit must be between 1 and 200",
    );
    reopened.close();
  });
});
