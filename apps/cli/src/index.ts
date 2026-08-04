import {
  DeterministicTaskRouter,
  InteractiveApprovalProvider,
  CodexCliPlanningAgent,
  GitWorktreeWorkspaceProvider,
  SqliteStore,
  WorkspaceLifecycleAgent,
  loadConfiguration,
} from "@conductor/adapters";
import type { Agent } from "@conductor/contracts";
import { Conductor, EngineeringWorkflow } from "@conductor/core";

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
const command = process.argv[2];
const buildMode = command === "--build";
const workflowMode = command === "--workflow";
const reviewMode = command === "--review";
const listMode = command === "--workspaces";
const inspectMode = command === "--inspect";
const acceptMode = command === "--accept";
const discardMode = command === "--discard";
const sourceTaskId = reviewMode ? process.argv[3] : undefined;
if (reviewMode && sourceTaskId === undefined) {
  throw new Error("Usage: npm run dev -- --review <builder-task-id> [focus]");
}
const workspaceTaskId =
  inspectMode || acceptMode || discardMode ? process.argv[3] : undefined;
if (
  (inspectMode || acceptMode || discardMode) &&
  workspaceTaskId === undefined
) {
  throw new Error(`${command} requires a builder task ID.`);
}
const branch = acceptMode ? process.argv[4] : undefined;
if (acceptMode && branch === undefined) {
  throw new Error("--accept requires a builder task ID and branch name.");
}
const goalArguments = buildMode
  ? process.argv.slice(3)
  : workflowMode
    ? process.argv.slice(3)
    : reviewMode
      ? process.argv.slice(4)
      : listMode
        ? []
        : inspectMode || discardMode
          ? process.argv.slice(4)
          : acceptMode
            ? process.argv.slice(5)
            : process.argv.slice(2);
const store = new SqliteStore(configuration.databasePath);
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
const workspaceManager = new WorkspaceLifecycleAgent(
  worktrees,
  async (taskId) => await store.getLatestReview(taskId),
);
const conductor = new Conductor({
  agents: [planner, builder, reviewer, workspaceManager],
  approvals: new InteractiveApprovalProvider(),
  router: new DeterministicTaskRouter(configuration.routing.rules),
  tasks: store,
  audit: store,
  executions: store,
});

const suppliedGoal = goalArguments.join(" ").trim();
if (workflowMode && suppliedGoal.length === 0) {
  throw new Error("Usage: npm run dev -- --workflow <coding goal>");
}
const goal = reviewMode
  ? `Review builder task ${String(sourceTaskId)}${suppliedGoal.length > 0 ? ` with focus: ${suppliedGoal}` : ""}`
  : listMode
    ? "List managed builder workspaces"
    : inspectMode
      ? `Inspect builder workspace ${String(workspaceTaskId)}`
      : acceptMode
        ? `Accept builder workspace ${String(workspaceTaskId)} as branch ${String(branch)}`
        : discardMode
          ? `Permanently discard builder workspace ${String(workspaceTaskId)}`
          : suppliedGoal || "Plan the Conductor MVP";
const capability = buildMode
  ? "coding"
  : reviewMode
    ? "code_review"
    : listMode
      ? "workspace_list"
      : inspectMode
        ? "workspace_inspect"
        : acceptMode
          ? "workspace_accept"
          : discardMode
            ? "workspace_discard"
            : "planning";
let response: Readonly<Record<string, unknown>>;
if (workflowMode) {
  const workflow = await new EngineeringWorkflow(conductor).run(suppliedGoal);
  response = {
    workflow,
    builderAudit: await store.list(workflow.builderTask.id),
    reviewAudit: await store.list(workflow.reviewTask.id),
    decision: {
      status: "awaiting_operator",
      workspaceId: workflow.builderTask.id,
      next: [
        `npm run dev -- --inspect ${workflow.builderTask.id}`,
        `npm run dev -- --accept ${workflow.builderTask.id} conductor/<branch>`,
        `npm run dev -- --discard ${workflow.builderTask.id}`,
      ],
    },
  };
} else {
  const task = await conductor.createTask({
    goal,
    capability,
    risk: buildMode || acceptMode || discardMode ? "high" : "low",
    metadata: buildMode
      ? { effects: ["create_detached_worktree", "write_workspace_files"] }
      : reviewMode
        ? {
            sourceTaskId,
            effects: ["read_builder_worktree", "produce_review"],
          }
        : inspectMode
          ? { sourceTaskId: workspaceTaskId, effects: ["read_workspace_diff"] }
          : acceptMode
            ? {
                sourceTaskId: workspaceTaskId,
                branch,
                effects: ["create_branch", "attach_worktree_to_branch"],
              }
            : discardMode
              ? {
                  sourceTaskId: workspaceTaskId,
                  effects: [
                    "force_remove_worktree",
                    "delete_uncommitted_changes",
                  ],
                }
              : {},
  });
  const result = await conductor.execute(task.id);
  response = { result, audit: await store.list(task.id) };
}

process.stdout.write(
  `${JSON.stringify(
    {
      mode: localDemo ? "local-demo" : "codex-cli",
      ...response,
    },
    null,
    2,
  )}\n`,
);
store.close();
