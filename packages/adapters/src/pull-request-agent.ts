import type {
  Agent,
  AgentDescriptor,
  ArtifactStore,
  Task,
  TaskQueryStore,
} from "@conductor/contracts";
import type { WorkspaceInspection } from "./git-worktree.js";

interface WorkspaceInspector {
  inspect(taskId: string): Promise<WorkspaceInspection>;
}

export class DraftPullRequestProposalAgent implements Agent {
  readonly descriptor: AgentDescriptor = {
    id: "draft-pr-proposal",
    name: "Draft pull-request proposal preparer",
    capabilities: ["draft_pr_proposal"],
    providerId: "local-evidence",
  };
  readonly #workspaces: WorkspaceInspector;
  readonly #tasks: TaskQueryStore;
  readonly #artifacts: ArtifactStore;
  readonly #reviewLookup: (
    builderTaskId: string,
  ) => Promise<{ readonly id: string; readonly status: string } | undefined>;

  constructor(
    workspaces: WorkspaceInspector,
    tasks: TaskQueryStore,
    artifacts: ArtifactStore,
    reviewLookup: (
      builderTaskId: string,
    ) => Promise<{ readonly id: string; readonly status: string } | undefined>,
  ) {
    this.#workspaces = workspaces;
    this.#tasks = tasks;
    this.#artifacts = artifacts;
    this.#reviewLookup = reviewLookup;
  }

  async execute(task: Task): Promise<unknown> {
    const builderTaskId = readString(task, "builderTaskId");
    const baseBranch = readString(task, "baseBranch");
    const title = readString(task, "title");
    const [workspace, builder, evidence] = await Promise.all([
      this.#workspaces.inspect(builderTaskId),
      this.#tasks.getTaskDetails(builderTaskId),
      this.#artifacts.get(`${builderTaskId}.review-evidence`),
    ]);
    if (builder === undefined) {
      throw new Error(`Builder task not found: ${builderTaskId}`);
    }
    if (workspace.branch === null) {
      throw new Error(
        `Builder workspace ${builderTaskId} must be accepted onto a branch first.`,
      );
    }
    const review = await findSuccessfulReview(
      this.#tasks,
      this.#reviewLookup,
      builderTaskId,
    );
    if (evidence === undefined) {
      throw new Error(
        `Review evidence not found for builder ${builderTaskId}.`,
      );
    }
    return {
      status: "approved_for_draft_pr_creation",
      draft: true,
      title,
      baseBranch,
      headBranch: workspace.branch,
      builderTaskId,
      reviewTaskId: review.task.id,
      evidence,
      workspace: {
        path: workspace.path,
        dirty: workspace.dirty,
        diffStat: workspace.diffStat,
      },
      publicationPerformed: false,
    };
  }
}

async function findSuccessfulReview(
  tasks: TaskQueryStore,
  reviewLookup: (
    builderTaskId: string,
  ) => Promise<{ readonly id: string; readonly status: string } | undefined>,
  builderTaskId: string,
) {
  const review = await reviewLookup(builderTaskId);
  if (review === undefined || review.status !== "succeeded") {
    throw new Error(
      `Builder ${builderTaskId} does not have a successful review.`,
    );
  }
  const details = await tasks.getTaskDetails(review.id);
  if (details === undefined)
    throw new Error(`Review task not found: ${review.id}`);
  return details;
}

function readString(task: Task, key: string): string {
  const value = task.metadata[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Draft PR proposal is missing ${key}.`);
  }
  return value;
}
