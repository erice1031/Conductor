import { describe, expect, it } from "vitest";
import type {
  ArtifactStore,
  Task,
  TaskDetails,
  TaskQueryStore,
} from "@conductor/contracts";
import { DraftPullRequestProposalAgent } from "../src/pull-request-agent.js";

const builder = task("builder-1", "coding", "succeeded", {});
const review = task("review-1", "code_review", "succeeded", {
  sourceTaskId: builder.id,
});
const details = (value: Task): TaskDetails => ({
  task: value,
  audit: [],
  spans: [],
});

describe("DraftPullRequestProposalAgent", () => {
  it("prepares an exact proposal from accepted and reviewed evidence", async () => {
    const tasks: TaskQueryStore = {
      listTasks: async () => [review, builder],
      getTaskDetails: async (id) =>
        id === builder.id
          ? details(builder)
          : id === review.id
            ? details(review)
            : undefined,
    };
    const artifacts: ArtifactStore = {
      putJson: async () => {
        throw new Error("not used");
      },
      get: async () => ({
        id: `${builder.id}.review-evidence`,
        mediaType: "application/json",
        uri: "/evidence.json",
        sha256: "a".repeat(64),
        sizeBytes: 100,
        createdAt: "2026-08-04T00:00:00.000Z",
      }),
    };
    const agent = new DraftPullRequestProposalAgent(
      {
        inspect: async () => ({
          path: "/workspaces/builder-1",
          branch: "conductor/feature",
          dirty: true,
          status: " M README.md",
          diffStat: "README.md | 1 +",
        }),
      },
      tasks,
      artifacts,
      async () => ({ id: review.id, status: review.status }),
    );

    const proposal = (await agent.execute(
      task("proposal-1", "draft_pr_proposal", "running", {
        builderTaskId: builder.id,
        baseBranch: "main",
        title: "Add feature",
      }),
    )) as Record<string, unknown>;

    expect(proposal).toMatchObject({
      status: "approved_for_draft_pr_creation",
      draft: true,
      title: "Add feature",
      baseBranch: "main",
      headBranch: "conductor/feature",
      publicationPerformed: false,
    });
  });

  it("rejects a detached workspace", async () => {
    const agent = new DraftPullRequestProposalAgent(
      {
        inspect: async () => ({
          path: "/workspaces/builder-1",
          branch: null,
          dirty: true,
          status: "",
          diffStat: "",
        }),
      },
      {
        listTasks: async () => [review],
        getTaskDetails: async () => details(builder),
      },
      {
        putJson: async () => {
          throw new Error("not used");
        },
        get: async () => undefined,
      },
      async () => ({ id: review.id, status: review.status }),
    );

    await expect(
      agent.execute(
        task("proposal-1", "draft_pr_proposal", "running", {
          builderTaskId: builder.id,
          baseBranch: "main",
          title: "Add feature",
        }),
      ),
    ).rejects.toThrow("must be accepted onto a branch first");
  });
});

function task(
  id: string,
  capability: string,
  status: Task["status"],
  metadata: Readonly<Record<string, unknown>>,
): Task {
  return {
    id,
    goal: id,
    capability,
    risk: "low",
    status,
    createdAt: "2026-08-04T00:00:00.000Z",
    updatedAt: "2026-08-04T00:00:00.000Z",
    metadata,
  };
}
