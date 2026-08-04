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
    expect(
      parseCommand([
        "plan",
        "Retry safely",
        "--idempotency-key",
        "job:2026-08-04/1",
      ]),
    ).toEqual({
      kind: "plan",
      goal: "Retry safely",
      idempotencyKey: "job:2026-08-04/1",
      json: false,
    });
    expect(parseCommand(["cancel", "task-1"])).toEqual({
      kind: "cancel",
      taskId: "task-1",
      json: false,
    });
    expect(
      parseCommand([
        "propose-pr",
        "builder-1",
        "main",
        "Add",
        "the",
        "feature",
      ]),
    ).toEqual({
      kind: "propose-pr",
      taskId: "builder-1",
      baseBranch: "main",
      title: "Add the feature",
      json: false,
    });
    expect(
      parseCommand([
        "remember",
        "operator-decision",
        "Use",
        "PostgreSQL",
        "in",
        "production",
      ]),
    ).toEqual({
      kind: "remember",
      source: "operator-decision",
      content: "Use PostgreSQL in production",
      json: false,
    });
    expect(parseCommand(["recall", "production", "database"])).toEqual({
      kind: "recall",
      query: "production database",
      json: false,
    });
    expect(
      parseCommand([
        "remember",
        "incident",
        "Temporary",
        "context",
        "--expires-at",
        "2026-08-05T00:00:00.000Z",
      ]),
    ).toEqual({
      kind: "remember",
      source: "incident",
      content: "Temporary context",
      expiresAt: "2026-08-05T00:00:00.000Z",
      json: false,
    });
    expect(
      parseCommand(["redact-memory", "memory-1", "Contains", "a", "secret"]),
    ).toEqual({
      kind: "redact-memory",
      entryId: "memory-1",
      reason: "Contains a secret",
      json: false,
    });
    expect(
      parseCommand(["delete-memory", "memory-1", "Retention", "request"]),
    ).toEqual({
      kind: "delete-memory",
      entryId: "memory-1",
      reason: "Retention request",
      json: false,
    });
    expect(parseCommand(["prune-memory"])).toEqual({
      kind: "prune-memory",
      json: false,
    });
    expect(parseCommand(["memory-conflicts"])).toEqual({
      kind: "memory-conflicts",
      json: false,
    });
    expect(
      parseCommand([
        "decide",
        "docs/decisions/0018-memory-backend-evaluation.md",
        "Use",
        "PostgreSQL",
        "with",
        "pgvector",
      ]),
    ).toEqual({
      kind: "decide",
      sourceUri: "docs/decisions/0018-memory-backend-evaluation.md",
      content: "Use PostgreSQL with pgvector",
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
    expect(() =>
      parseCommand(["plan", "Task", "--idempotency-key", "bad key"]),
    ).toThrow("--idempotency-key requires");
    expect(() => parseCommand(["cancel"])).toThrow(
      "cancel requires one task ID",
    );
    expect(() => parseCommand(["propose-pr", "builder-1"])).toThrow(
      "propose-pr requires a builder task ID, base branch, and title",
    );
    expect(() => parseCommand(["remember", "source-only"])).toThrow(
      "remember requires a provenance source and content",
    );
    expect(() => parseCommand(["recall"])).toThrow("recall requires a query");
    expect(() => parseCommand(["redact-memory", "memory-1"])).toThrow(
      "requires a memory ID and reason",
    );
    expect(() => parseCommand(["delete-memory", "memory-1"])).toThrow(
      "requires a memory ID and reason",
    );
    expect(() => parseCommand(["prune-memory", "invalid"])).toThrow(
      "timestamp must be valid ISO time",
    );
    expect(() =>
      parseCommand(["recall", "query", "--expires-at", "2026-08-05"]),
    ).toThrow("only valid with remember");
    expect(() => parseCommand(["decide", "source-only"])).toThrow(
      "decide requires a source URI and decision text",
    );
  });

  it("parses durable task history commands", () => {
    expect(parseCommand(["tasks"])).toEqual({
      kind: "tasks",
      limit: 20,
      json: false,
    });
    expect(parseCommand(["tasks", "50", "--json"])).toEqual({
      kind: "tasks",
      limit: 50,
      json: true,
    });
    expect(parseCommand(["show", "task-1"])).toEqual({
      kind: "show",
      taskId: "task-1",
      json: false,
    });
    expect(parseCommand(["workflow", "workflow-1"])).toEqual({
      kind: "workflow",
      workflowId: "workflow-1",
      json: false,
    });
    expect(
      parseCommand([
        "reconcile-workflow",
        "workflow-1",
        "2026-08-04T12:00:00.000Z",
      ]),
    ).toEqual({
      kind: "reconcile-workflow",
      workflowId: "workflow-1",
      asOf: "2026-08-04T12:00:00.000Z",
      json: false,
    });
    expect(() => parseCommand(["tasks", "201"])).toThrow(
      "tasks limit must be an integer between 1 and 200",
    );
    expect(() => parseCommand(["workflow"])).toThrow(
      "workflow requires one workflow ID",
    );
    expect(() =>
      parseCommand(["reconcile-workflow", "workflow-1", "not-a-date"]),
    ).toThrow("reconcile-workflow timestamp must be valid ISO time");
  });
});

describe("renderHuman", () => {
  it("renders workflow evidence without implying publication", () => {
    const rendered = renderHuman(
      { kind: "run", goal: "Build it", json: false },
      {
        workflow: {
          builderTask: { id: "builder-1" },
          reviewExecution: { output: "No findings." },
        },
        evidence: {
          uri: "/tmp/artifacts/builder-1.review-evidence.json",
          sha256: "abc123",
        },
      },
    );
    expect(rendered).toContain("Evidence: /tmp/artifacts");
    expect(rendered).toContain("SHA-256: abc123");
    expect(rendered).toContain("No branch or deletion action was taken.");
  });

  it("renders an approved proposal without claiming publication", () => {
    const rendered = renderHuman(
      {
        kind: "propose-pr",
        taskId: "builder-1",
        baseBranch: "main",
        title: "Add feature",
        json: false,
      },
      {
        result: {
          output: {
            title: "Add feature",
            baseBranch: "main",
            headBranch: "conductor/feature",
            evidence: { uri: "/evidence.json", sha256: "abc123" },
          },
        },
      },
    );
    expect(rendered).toContain("Draft pull-request proposal approved.");
    expect(rendered).toContain("Base: main");
    expect(rendered).toContain("Head: conductor/feature");
    expect(rendered).toContain("No pull request was created or published.");
  });

  it("renders provenance-first memory writes and recall", () => {
    expect(
      renderHuman(
        {
          kind: "remember",
          source: "operator",
          content: "Use PostgreSQL",
          json: false,
        },
        {
          result: {
            output: { id: "memory-1", contentSha256: "abc123" },
          },
        },
      ),
    ).toContain("Knowledge stored with provenance.");

    const recalled = renderHuman(
      { kind: "recall", query: "PostgreSQL", json: false },
      {
        result: {
          output: [
            {
              score: 1,
              entry: {
                id: "memory-1",
                content: "Use PostgreSQL",
                provenance: { source: "operator" },
              },
            },
          ],
        },
      },
    );
    expect(recalled).toContain("1.00  memory-1  operator");
    expect(recalled).toContain("Use PostgreSQL");
  });

  it("renders governed memory lifecycle outcomes", () => {
    expect(
      renderHuman(
        {
          kind: "redact-memory",
          entryId: "memory-1",
          reason: "Secret",
          json: false,
        },
        {
          result: {
            output: {
              entryId: "memory-1",
              action: "redacted",
              priorContentSha256: "abc123",
              reason: "Secret",
              occurredAt: "2026-08-04T00:00:00.000Z",
            },
          },
        },
      ),
    ).toContain("Memory memory-1 redacted.");
    expect(
      renderHuman(
        { kind: "prune-memory", json: false },
        { result: { output: [{ entryId: "memory-1" }] } },
      ),
    ).toBe("Deleted 1 expired memory.");
    expect(
      renderHuman(
        { kind: "memory-conflicts", json: false },
        {
          result: {
            output: [
              {
                sourceUri: "conductor://decision/1",
                entries: [{}, {}],
              },
            ],
          },
        },
      ),
    ).toContain("conductor://decision/1  2 differing entries");
  });

  it("renders approved decision storage distinctly", () => {
    expect(
      renderHuman(
        {
          kind: "decide",
          sourceUri: "docs/decisions/0018.md",
          content: "Use PostgreSQL",
          json: false,
        },
        {
          result: {
            output: {
              id: "memory-1",
              contentSha256: "abc123",
              kind: "decision",
            },
          },
        },
      ),
    ).toContain("Approved decision stored with provenance.");
  });

  it("renders an empty workspace inventory concisely", () => {
    expect(
      renderHuman(
        { kind: "workspaces", json: false },
        { result: { output: [] } },
      ),
    ).toBe("No active builder workspaces.");
  });

  it("renders immediate and requested cancellation accurately", () => {
    expect(
      renderHuman(
        { kind: "cancel", taskId: "task-1", json: false },
        { cancellation: { status: "cancelled" } },
      ),
    ).toBe("Task task-1 is cancelled.");
    expect(
      renderHuman(
        { kind: "cancel", taskId: "task-2", json: false },
        { cancellation: { status: "cancellation_requested" } },
      ),
    ).toContain("has not been forcibly terminated");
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

  it("renders durable task lists and details", () => {
    expect(
      renderHuman(
        { kind: "tasks", limit: 20, json: false },
        {
          result: {
            output: [
              {
                id: "task-1",
                status: "completed",
                capability: "planning",
                createdAt: "2026-08-04T00:00:00.000Z",
                goal: "Plan it",
              },
            ],
          },
        },
      ),
    ).toContain("task-1  completed  planning");

    const details = renderHuman(
      { kind: "show", taskId: "task-1", json: false },
      {
        result: {
          output: {
            task: {
              id: "task-1",
              status: "completed",
              capability: "planning",
              risk: "low",
              createdAt: "2026-08-04T00:00:00.000Z",
              goal: "Plan it",
            },
            execution: {
              agentId: "planner",
              output: "Done",
              startedAt: "2026-08-04T00:00:00.000Z",
              completedAt: "2026-08-04T00:00:01.000Z",
            },
            audit: [
              {
                occurredAt: "2026-08-04T00:00:00.000Z",
                type: "task.created",
              },
            ],
            spans: [
              {
                traceId: "0123456789abcdef0123456789abcdef",
                spanId: "0123456789abcdef",
                name: "conductor.task.execute",
                status: "ok",
              },
            ],
            metrics: {
              outcome: "succeeded",
              latencyMs: 1000,
              usage: {
                inputTokens: 10,
                outputTokens: 5,
                totalTokens: 15,
              },
              costStatus: "unavailable",
              costReason: "No pricing policy.",
            },
            budgetCharges: [
              {
                kind: "provider",
                scopeId: "codex-cli",
                executions: 1,
                tokens: 15,
                durationMs: 1000,
                limit: { maxExecutions: 500, maxTokens: 20000000 },
              },
            ],
          },
        },
      },
    );
    expect(details).toContain("Agent: planner");
    expect(details).toContain("Result:\nDone");
    expect(details).toContain("2026-08-04T00:00:00.000Z  task.created");
    expect(details).toContain("task.created");
    expect(details).toContain("Trace ID: 0123456789abcdef0123456789abcdef");
    expect(details).toContain("ok  conductor.task.execute");
    expect(details).toContain("Latency: 1000 ms");
    expect(details).toContain("Tokens: 15 total (10 input, 5 output)");
    expect(details).toContain(
      "provider/codex-cli: 1 execution, 15 tokens, 1000 ms",
    );
    expect(details).toContain("Estimated cost: unavailable");
  });

  it("renders durable workflow dependencies", () => {
    const rendered = renderHuman(
      { kind: "workflow", workflowId: "workflow-1", json: false },
      {
        result: {
          output: {
            id: "workflow-1",
            name: "engineering-build-review",
            status: "running",
            steps: [
              {
                key: "build",
                taskId: "task-1",
                status: "succeeded",
                access: "write",
                concurrencyKey: "repository",
                dependsOn: [],
              },
              {
                key: "review",
                taskId: "task-2",
                initialTaskId: "task-0",
                status: "ready",
                access: "read",
                concurrencyKey: "repository",
                attempt: 2,
                maxAttempts: 3,
                leaseOwner: "worker-1",
                leaseExpiresAt: "2026-08-04T12:15:00.000Z",
                dependsOn: ["build"],
              },
            ],
          },
        },
      },
    );
    expect(rendered).toContain("Workflow: workflow-1");
    expect(rendered).toContain("succeeded  build");
    expect(rendered).toContain("ready  review");
    expect(rendered).toContain("depends=build");
    expect(rendered).toContain("attempt=2/3");
    expect(rendered).toContain("lease=worker-1");
  });
});
