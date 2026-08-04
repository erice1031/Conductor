import type {
  Agent,
  AgentDescriptor,
  Task,
  WorkflowStore,
} from "@conductor/contracts";

export class WorkflowQueryAgent implements Agent {
  readonly descriptor: AgentDescriptor = {
    id: "workflow-query",
    name: "Durable workflow query",
    capabilities: ["workflow_show"],
    providerId: "sqlite",
  };
  readonly #workflows: WorkflowStore;

  constructor(workflows: WorkflowStore) {
    this.#workflows = workflows;
  }

  async execute(task: Task): Promise<unknown> {
    const workflowId = task.metadata.workflowId;
    if (typeof workflowId !== "string") {
      throw new Error("Workflow query task is missing workflowId.");
    }
    const workflow = await this.#workflows.getWorkflow(workflowId);
    if (workflow === undefined) {
      throw new Error(`Workflow not found: ${workflowId}`);
    }
    return workflow;
  }
}
