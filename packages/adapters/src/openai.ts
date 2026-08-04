import OpenAI from "openai";
import type { Agent, AgentDescriptor, ModelResult } from "@conductor/contracts";

export interface OpenAIPlanningAgentOptions {
  readonly apiKey?: string;
  readonly model: string;
  readonly timeoutMs: number;
  readonly maxOutputTokens: number;
}

export class OpenAIPlanningAgent implements Agent {
  readonly descriptor: AgentDescriptor = {
    id: "planner",
    name: "OpenAI planning agent",
    capabilities: ["planning"],
    providerId: "openai",
  };
  readonly #client: OpenAI;
  readonly #model: string;
  readonly #maxOutputTokens: number;

  constructor(options: OpenAIPlanningAgentOptions) {
    this.#client = new OpenAI({
      apiKey: options.apiKey,
      timeout: options.timeoutMs,
      maxRetries: 2,
    });
    this.#model = options.model;
    this.#maxOutputTokens = options.maxOutputTokens;
  }

  async execute(task: Parameters<Agent["execute"]>[0]): Promise<ModelResult> {
    const response = await this.#client.responses.create({
      model: this.#model,
      instructions:
        "You are Conductor's planning specialist. Produce a concise, actionable plan. State assumptions, risks, dependencies, verification, and approval points. Do not claim to have performed actions.",
      input: task.goal,
      max_output_tokens: this.#maxOutputTokens,
    });
    return {
      providerId: "openai",
      model: this.#model,
      responseId: response.id,
      output: response.output_text,
      usage: {
        inputTokens: response.usage?.input_tokens ?? 0,
        outputTokens: response.usage?.output_tokens ?? 0,
        totalTokens: response.usage?.total_tokens ?? 0,
      },
    };
  }
}
