import {
  DeterministicTaskRouter,
  InteractiveApprovalProvider,
  OpenAIPlanningAgent,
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
const apiKey = process.env.OPENAI_API_KEY;
const openAIModel =
  process.env.CONDUCTOR_OPENAI_MODEL ?? configuration.openai.model;
const planner =
  apiKey === undefined || apiKey.length === 0
    ? localPlanner
    : new OpenAIPlanningAgent({
        apiKey,
        model: openAIModel,
        timeoutMs: configuration.openai.timeoutMs,
        maxOutputTokens: configuration.openai.maxOutputTokens,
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
      mode: apiKey === undefined ? "local-demo" : "openai",
      result,
      audit,
    },
    null,
    2,
  )}\n`,
);
store.close();
