import type {
  Agent,
  ApprovalProvider,
  NewTask,
  RoutingDecision,
  Task,
  TaskExecution,
  TaskRouter,
  TaskStore,
} from "@conductor/contracts";

export interface ConductorDependencies {
  readonly agents: readonly Agent[];
  readonly approvals: ApprovalProvider;
  readonly router: TaskRouter;
  readonly tasks: TaskStore;
  readonly now?: () => Date;
}

export class Conductor {
  readonly #agents: ReadonlyMap<string, Agent>;
  readonly #approvals: ApprovalProvider;
  readonly #router: TaskRouter;
  readonly #tasks: TaskStore;
  readonly #now: () => Date;

  constructor(dependencies: ConductorDependencies) {
    this.#agents = new Map(
      dependencies.agents.map((agent) => [agent.descriptor.id, agent]),
    );
    this.#approvals = dependencies.approvals;
    this.#router = dependencies.router;
    this.#tasks = dependencies.tasks;
    this.#now = dependencies.now ?? (() => new Date());
  }

  createTask(input: NewTask): Promise<Task> {
    if (input.goal.trim().length === 0) {
      throw new Error("A task goal is required.");
    }

    return this.#tasks.create(input);
  }

  async execute(taskId: string): Promise<TaskExecution> {
    const task = await this.#requireTask(taskId);
    await this.#tasks.updateStatus(task.id, "planning");

    const route = await this.#router.route(
      task,
      [...this.#agents.values()].map((agent) => agent.descriptor),
    );
    const agent = this.#agents.get(route.agentId);
    if (agent === undefined) {
      throw new Error(`Router selected unknown agent: ${route.agentId}`);
    }

    await this.#authorize(task, route);
    await this.#tasks.updateStatus(task.id, "running");
    const startedAt = this.#now().toISOString();

    try {
      const output = await agent.execute(task);
      const completedAt = this.#now().toISOString();
      await this.#tasks.updateStatus(task.id, "succeeded");
      return {
        taskId: task.id,
        agentId: agent.descriptor.id,
        output,
        startedAt,
        completedAt,
      };
    } catch (error) {
      await this.#tasks.updateStatus(task.id, "failed");
      throw error;
    }
  }

  async #authorize(task: Task, route: RoutingDecision): Promise<void> {
    if (task.risk === "low") {
      return;
    }

    await this.#tasks.updateStatus(task.id, "awaiting_approval");
    const decision = await this.#approvals.request({
      taskId: task.id,
      risk: task.risk,
      summary: `${route.agentId} will execute: ${task.goal}`,
    });

    if (!decision.approved) {
      await this.#tasks.updateStatus(task.id, "cancelled");
      throw new Error(`Task ${task.id} was not approved.`);
    }
  }

  async #requireTask(taskId: string): Promise<Task> {
    const task = await this.#tasks.get(taskId);
    if (task === undefined) {
      throw new Error(`Task not found: ${taskId}`);
    }
    return task;
  }
}
