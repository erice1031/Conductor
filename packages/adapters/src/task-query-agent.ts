import type {
  Agent,
  AgentDescriptor,
  Task,
  TaskQueryStore,
} from "@conductor/contracts";

export class TaskQueryAgent implements Agent {
  readonly descriptor: AgentDescriptor = {
    id: "task-query",
    name: "Durable task history reader",
    capabilities: ["task_list", "task_show"],
    providerId: "local-store",
  };
  readonly #store: TaskQueryStore;

  constructor(store: TaskQueryStore) {
    this.#store = store;
  }

  async execute(task: Task): Promise<unknown> {
    if (task.capability === "task_list") {
      const limit = task.metadata.limit;
      return await this.#store.listTasks(
        typeof limit === "number" ? limit : 20,
      );
    }
    if (task.capability === "task_show") {
      const targetTaskId = task.metadata.targetTaskId;
      if (typeof targetTaskId !== "string") {
        throw new Error("Task query is missing targetTaskId.");
      }
      const details = await this.#store.getTaskDetails(targetTaskId);
      if (details === undefined) {
        throw new Error(`Task not found: ${targetTaskId}`);
      }
      return details;
    }
    throw new Error(`Unsupported task query capability: ${task.capability}`);
  }
}
