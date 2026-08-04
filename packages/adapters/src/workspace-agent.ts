import type { Agent, AgentDescriptor, Task } from "@conductor/contracts";
import type { GitWorktreeWorkspaceProvider } from "./git-worktree.js";

export class WorkspaceLifecycleAgent implements Agent {
  readonly descriptor: AgentDescriptor = {
    id: "workspace-manager",
    name: "Git workspace lifecycle manager",
    capabilities: [
      "workspace_list",
      "workspace_inspect",
      "workspace_accept",
      "workspace_discard",
    ],
    providerId: "local-git",
  };
  readonly #worktrees: GitWorktreeWorkspaceProvider;
  readonly #reviewLookup: (
    sourceTaskId: string,
  ) => Promise<{ readonly id: string; readonly status: string } | undefined>;

  constructor(
    worktrees: GitWorktreeWorkspaceProvider,
    reviewLookup: (
      sourceTaskId: string,
    ) => Promise<{ readonly id: string; readonly status: string } | undefined>,
  ) {
    this.#worktrees = worktrees;
    this.#reviewLookup = reviewLookup;
  }

  async execute(task: Task): Promise<unknown> {
    switch (task.capability) {
      case "workspace_list": {
        const workspaces = await this.#worktrees.list();
        return await Promise.all(
          workspaces.map(async (workspace) => ({
            ...workspace,
            latestReview: await this.#reviewLookup(workspace.taskId),
          })),
        );
      }
      case "workspace_inspect":
        return await this.#worktrees.inspect(
          readString(task.metadata, "sourceTaskId"),
        );
      case "workspace_accept":
        return await this.#worktrees.accept(
          readString(task.metadata, "sourceTaskId"),
          readString(task.metadata, "branch"),
        );
      case "workspace_discard":
        return await this.#worktrees.discard(
          readString(task.metadata, "sourceTaskId"),
        );
      default:
        throw new Error(`Unsupported workspace capability: ${task.capability}`);
    }
  }
}

function readString(
  metadata: Readonly<Record<string, unknown>>,
  key: string,
): string {
  const value = metadata[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Workspace task is missing ${key}.`);
  }
  return value;
}
