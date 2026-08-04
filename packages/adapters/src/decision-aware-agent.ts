import type {
  Agent,
  AgentDescriptor,
  MemoryLifecycleProvider,
  MemorySearchResult,
  Task,
} from "@conductor/contracts";

export interface PlanningDecisionContext {
  readonly memoryId: string;
  readonly content: string;
  readonly score: number;
  readonly source: string;
  readonly sourceUri: string;
  readonly capturedAt: string;
}

export class DecisionAwarePlanningAgent implements Agent {
  readonly descriptor: AgentDescriptor;
  readonly #agent: Agent;
  readonly #memory: MemoryLifecycleProvider;
  readonly #limit: number;

  constructor(agent: Agent, memory: MemoryLifecycleProvider, limit = 5) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
      throw new Error("Planning decision limit must be between 1 and 20.");
    }
    this.#agent = agent;
    this.#memory = memory;
    this.#limit = limit;
    this.descriptor = agent.descriptor;
  }

  async execute(task: Task): Promise<unknown> {
    const matches = await this.#memory.searchDecisions(task.goal, this.#limit);
    const decisions = matches.flatMap(toDecisionContext);
    const output = await this.#agent.execute({
      ...task,
      metadata: {
        ...task.metadata,
        planningDecisionContext: decisions,
      },
    });
    const planningDecisionMemoryIds = decisions.map(
      (decision) => decision.memoryId,
    );
    return typeof output === "object" &&
      output !== null &&
      !Array.isArray(output)
      ? { ...output, planningDecisionMemoryIds }
      : { output, planningDecisionMemoryIds };
  }
}

function toDecisionContext(
  match: MemorySearchResult,
): readonly PlanningDecisionContext[] {
  const sourceUri = match.entry.provenance.sourceUri;
  if (sourceUri === undefined) return [];
  return [
    {
      memoryId: match.entry.id,
      content: match.entry.content,
      score: match.score,
      source: match.entry.provenance.source,
      sourceUri,
      capturedAt: match.entry.provenance.capturedAt,
    },
  ];
}
