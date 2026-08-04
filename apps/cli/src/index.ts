import {
  DeterministicTaskRouter,
  InteractiveApprovalProvider,
  CodexCliPlanningAgent,
  GitWorktreeWorkspaceProvider,
  SqliteStore,
  loadConfiguration,
} from "@conductor/adapters";
import type { Agent } from "@conductor/contracts";
import { Conductor } from "@conductor/core";

const localPlanner: Agent = {
  descriptor: {
    id: "planner",
    name: "Local demonstration planner",
    capabilities: ["planning"],
    providerId: "local-demo",
  },
  execute: async (task) => ({
    message: "Provider adapters are not configured yet.",
    goal: task.goal,
  }),
};

const configPath =
  process.env.CONDUCTOR_CONFIG_PATH ?? "./config/conductor.example.json";
const configuration = await loadConfiguration(configPath);
const localDemo = process.env.CONDUCTOR_LOCAL_DEMO === "1";
const buildMode = process.argv[2] === "--build";
const reviewMode = process.argv[2] === "--review";
const sourceTaskId = reviewMode ? process.argv[3] : undefined;
if (reviewMode && sourceTaskId === undefined) {
  throw new Error("Usage: npm run dev -- --review <builder-task-id> [focus]");
}
const goalArguments = buildMode
  ? process.argv.slice(3)
  : reviewMode
    ? process.argv.slice(4)
    : process.argv.slice(2);
const worktrees = new GitWorktreeWorkspaceProvider(
  process.cwd(),
  configuration.workspaceRoot,
);
const planner = localDemo
  ? localPlanner
  : new CodexCliPlanningAgent({
      command: configuration.codex.command,
      cwd: process.cwd(),
      ...(configuration.codex.model === undefined
        ? {}
        : { model: configuration.codex.model }),
      sandbox: configuration.codex.sandbox,
      timeoutMs: configuration.codex.timeoutMs,
    });
const builder = new CodexCliPlanningAgent({
  command: configuration.codex.command,
  cwd: process.cwd(),
  descriptor: {
    id: "builder-codex",
    name: "Codex CLI builder",
    capabilities: ["coding"],
    providerId: "codex-cli",
  },
  instructions: [
    "You are Conductor's implementation specialist.",
    "Work only inside the provided isolated Git worktree.",
    "Implement the requested change, run proportionate validation, and summarize files changed.",
    "Do not commit, push, open pull requests, deploy, access secrets, or modify external systems.",
  ].join("\n"),
  resolveCwd: async (task) => await worktrees.create(task.id),
  ...(configuration.codex.model === undefined
    ? {}
    : { model: configuration.codex.model }),
  sandbox: "workspace-write",
  timeoutMs: configuration.codex.timeoutMs,
});
const reviewer = new CodexCliPlanningAgent({
  command: configuration.codex.command,
  cwd: process.cwd(),
  descriptor: {
    id: "reviewer-codex",
    name: "Codex CLI reviewer",
    capabilities: ["code_review"],
    providerId: "codex-cli",
  },
  instructions: [
    "Review the uncommitted builder changes for correctness, regressions, security, and missing tests.",
    "Report only actionable findings, prioritized by severity, with file and line references.",
    "Do not modify files. If there are no findings, say so and identify residual testing risks.",
  ].join("\n"),
  resolveCwd: async (task) => {
    const linkedTaskId = task.metadata.sourceTaskId;
    if (typeof linkedTaskId !== "string") {
      throw new Error("Review task is missing sourceTaskId.");
    }
    return await worktrees.open(linkedTaskId);
  },
  mode: "review-uncommitted",
  ...(configuration.codex.model === undefined
    ? {}
    : { model: configuration.codex.model }),
  sandbox: "read-only",
  timeoutMs: configuration.codex.timeoutMs,
});
const store = new SqliteStore(configuration.databasePath);
const conductor = new Conductor({
  agents: [planner, builder, reviewer],
  approvals: new InteractiveApprovalProvider(),
  router: new DeterministicTaskRouter(configuration.routing.rules),
  tasks: store,
  audit: store,
  executions: store,
});

const suppliedGoal = goalArguments.join(" ").trim();
const goal = reviewMode
  ? `Review builder task ${String(sourceTaskId)}${suppliedGoal.length > 0 ? ` with focus: ${suppliedGoal}` : ""}`
  : suppliedGoal || "Plan the Conductor MVP";
const task = await conductor.createTask({
  goal,
  capability: buildMode ? "coding" : reviewMode ? "code_review" : "planning",
  risk: buildMode ? "high" : "low",
  metadata: buildMode
    ? { effects: ["create_detached_worktree", "write_workspace_files"] }
    : reviewMode
      ? {
          sourceTaskId,
          effects: ["read_builder_worktree", "produce_review"],
        }
      : {},
});
const result = await conductor.execute(task.id);
const audit = await store.list(task.id);

process.stdout.write(
  `${JSON.stringify(
    {
      mode: localDemo ? "local-demo" : "codex-cli",
      result,
      audit,
    },
    null,
    2,
  )}\n`,
);
store.close();
