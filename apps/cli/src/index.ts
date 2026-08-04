import {
  DenyByDefaultApprovalProvider,
  DeterministicTaskRouter,
  InMemoryTaskStore,
} from "@conductor/adapters";
import type { Agent } from "@conductor/contracts";
import { Conductor } from "@conductor/core";

const planner: Agent = {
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

const conductor = new Conductor({
  agents: [planner],
  approvals: new DenyByDefaultApprovalProvider(),
  router: new DeterministicTaskRouter([
    { capability: "planning", agentId: "planner", priority: 100 },
  ]),
  tasks: new InMemoryTaskStore(),
});

const goal = process.argv.slice(2).join(" ").trim() || "Plan the Conductor MVP";
const task = await conductor.createTask({ goal, capability: "planning" });
const result = await conductor.execute(task.id);

process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
