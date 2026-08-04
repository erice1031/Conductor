import { describe, expect, it } from "vitest";
import { parseCommand } from "../src/commands.js";
import { renderHuman } from "../src/render.js";

describe("parseCommand", () => {
  it("parses named commands and global JSON output", () => {
    expect(parseCommand(["run", "Fix", "the", "bug", "--json"])).toEqual({
      kind: "run",
      goal: "Fix the bug",
      json: true,
    });
    expect(parseCommand(["accept", "task-1", "conductor/fix"])).toEqual({
      kind: "accept",
      taskId: "task-1",
      branch: "conductor/fix",
      json: false,
    });
  });

  it("keeps legacy flags and plain planning prompts compatible", () => {
    expect(parseCommand(["--workflow", "Fix it"]).kind).toBe("run");
    expect(parseCommand(["Plan", "this"])).toEqual({
      kind: "plan",
      goal: "Plan this",
      json: false,
    });
  });

  it("rejects missing destructive command arguments", () => {
    expect(() => parseCommand(["discard"])).toThrow(
      "discard requires one builder task ID",
    );
    expect(() => parseCommand(["accept", "task-1"])).toThrow(
      "accept requires a builder task ID and branch name",
    );
  });
});

describe("renderHuman", () => {
  it("renders an empty workspace inventory concisely", () => {
    expect(
      renderHuman(
        { kind: "workspaces", json: false },
        { result: { output: [] } },
      ),
    ).toBe("No active builder workspaces.");
  });

  it("renders model output without the JSON envelope", () => {
    const rendered = renderHuman(
      { kind: "plan", goal: "Plan", json: false },
      {
        result: {
          taskId: "task-1",
          agentId: "planner",
          output: { output: "First, validate the inputs." },
        },
      },
    );
    expect(rendered).toContain("Task: task-1");
    expect(rendered).toContain("First, validate the inputs.");
  });
});
