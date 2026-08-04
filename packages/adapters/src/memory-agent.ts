import { createHash } from "node:crypto";
import type {
  Agent,
  AgentDescriptor,
  MemoryLifecycleProvider,
  Task,
} from "@conductor/contracts";

export class MemoryAgent implements Agent {
  readonly descriptor: AgentDescriptor = {
    id: "shared-memory",
    name: "Provenance-first shared memory",
    capabilities: [
      "memory_remember",
      "memory_decide",
      "memory_recall",
      "memory_redact",
      "memory_delete",
      "memory_prune",
      "memory_contradictions",
    ],
    providerId: "sqlite-memory",
  };
  readonly #memory: MemoryLifecycleProvider;
  readonly #now: () => Date;
  readonly #staged = new Map<string, string>();

  constructor(
    memory: MemoryLifecycleProvider,
    now: () => Date = () => new Date(),
  ) {
    this.#memory = memory;
    this.#now = now;
  }

  stage(content: string): string {
    const normalized = content.trim();
    if (normalized.length === 0) throw new Error("Memory content is required.");
    const sha256 = createHash("sha256").update(normalized).digest("hex");
    this.#staged.set(sha256, normalized);
    return sha256;
  }

  async execute(task: Task): Promise<unknown> {
    if (
      task.capability === "memory_remember" ||
      task.capability === "memory_decide"
    ) {
      const contentSha256 = readString(task, "contentSha256");
      const content = this.#staged.get(contentSha256);
      if (content === undefined) {
        throw new Error(
          "Approved memory content is no longer staged in this process.",
        );
      }
      const entry = await this.#memory.remember({
        kind: task.capability === "memory_decide" ? "decision" : "knowledge",
        content,
        provenance: {
          source: readString(task, "source"),
          ...(typeof task.metadata.sourceUri === "string"
            ? { sourceUri: task.metadata.sourceUri }
            : {}),
          capturedAt: this.#now().toISOString(),
          taskId: task.id,
        },
        ...(typeof task.metadata.expiresAt === "string"
          ? { expiresAt: task.metadata.expiresAt }
          : {}),
      });
      this.#staged.delete(contentSha256);
      return entry;
    }
    if (task.capability === "memory_recall") {
      return await this.#memory.search(
        readString(task, "query"),
        typeof task.metadata.limit === "number" ? task.metadata.limit : 10,
      );
    }
    if (task.capability === "memory_redact") {
      return await this.#memory.redact(
        readString(task, "entryId"),
        readString(task, "reason"),
      );
    }
    if (task.capability === "memory_delete") {
      return await this.#memory.delete(
        readString(task, "entryId"),
        readString(task, "reason"),
      );
    }
    if (task.capability === "memory_prune") {
      return await this.#memory.pruneExpired(
        typeof task.metadata.asOf === "string" ? task.metadata.asOf : undefined,
      );
    }
    if (task.capability === "memory_contradictions") {
      return await this.#memory.findContradictions();
    }
    throw new Error(`Unsupported memory capability: ${task.capability}`);
  }
}

function readString(task: Task, key: string): string {
  const value = task.metadata[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Memory task is missing ${key}.`);
  }
  return value;
}
