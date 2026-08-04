import {
  DeterministicTaskRouter,
  InteractiveApprovalProvider,
  CodexCliPlanningAgent,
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
const store = new SqliteStore(configuration.databasePath);
const conductor = new Conductor({
  agents: [planner],
  approvals: new InteractiveApprovalProvider(),
  router: new DeterministicTaskRouter(configuration.routing.rules),
  tasks: store,
  audit: store,
  executions: store,
});

const goal = process.argv.slice(2).join(" ").trim() || "Plan the Conductor MVP";
const task = await conductor.createTask({ goal, capability: "planning" });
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
