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
const goalArguments = buildMode ? process.argv.slice(3) : process.argv.slice(2);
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
const store = new SqliteStore(configuration.databasePath);
const conductor = new Conductor({
  agents: [planner, builder],
  approvals: new InteractiveApprovalProvider(),
  router: new DeterministicTaskRouter(configuration.routing.rules),
  tasks: store,
  audit: store,
  executions: store,
});

const goal = goalArguments.join(" ").trim() || "Plan the Conductor MVP";
const task = await conductor.createTask({
  goal,
  capability: buildMode ? "coding" : "planning",
  risk: buildMode ? "high" : "low",
  metadata: buildMode
    ? { effects: ["create_detached_worktree", "write_workspace_files"] }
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
