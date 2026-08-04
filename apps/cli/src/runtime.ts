import {
  DeterministicTaskRouter,
  DraftPullRequestProposalAgent,
  InteractiveApprovalProvider,
  CodexCliPlanningAgent,
  DecisionAwarePlanningAgent,
  FileArtifactStore,
  GitWorktreeWorkspaceProvider,
  MemoryAgent,
  RegisteredArtifactStore,
  SqliteStore,
  SqliteMemoryStore,
  TaskQueryAgent,
  WorkspaceLifecycleAgent,
  WorkflowQueryAgent,
  loadConfiguration,
} from "@conductor/adapters";
import type { Agent } from "@conductor/contracts";
import { Conductor, EngineeringWorkflow } from "@conductor/core";
import type { CliCommand } from "./commands.js";

const localPlanner: Agent = {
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

export async function runCommand(
  parsed: Exclude<CliCommand, { readonly kind: "help" }>,
): Promise<Readonly<Record<string, unknown>>> {
  const configPath =
    process.env.CONDUCTOR_CONFIG_PATH ?? "./config/conductor.example.json";
  const configuration = await loadConfiguration(configPath);
  const localDemo = process.env.CONDUCTOR_LOCAL_DEMO === "1";
  const buildMode = parsed.kind === "build";
  const workflowMode = parsed.kind === "run";
  const reviewMode = parsed.kind === "review";
  const listMode = parsed.kind === "workspaces";
  const tasksMode = parsed.kind === "tasks";
  const showMode = parsed.kind === "show";
  const workflowShowMode = parsed.kind === "workflow";
  const workflowReconcileMode = parsed.kind === "reconcile-workflow";
  const cancelMode = parsed.kind === "cancel";
  const inspectMode = parsed.kind === "inspect";
  const acceptMode = parsed.kind === "accept";
  const discardMode = parsed.kind === "discard";
  const proposePrMode = parsed.kind === "propose-pr";
  const rememberMode = parsed.kind === "remember";
  const decideMode = parsed.kind === "decide";
  const recallMode = parsed.kind === "recall";
  const redactMemoryMode = parsed.kind === "redact-memory";
  const deleteMemoryMode = parsed.kind === "delete-memory";
  const pruneMemoryMode = parsed.kind === "prune-memory";
  const memoryConflictsMode = parsed.kind === "memory-conflicts";
  const sourceTaskId = reviewMode ? parsed.taskId : undefined;
  const workspaceTaskId =
    inspectMode || acceptMode || discardMode ? parsed.taskId : undefined;
  const queryTaskId = showMode ? parsed.taskId : undefined;
  const queryWorkflowId = workflowShowMode ? parsed.workflowId : undefined;
  const reconcileWorkflowId = workflowReconcileMode
    ? parsed.workflowId
    : undefined;
  const cancellationTaskId = cancelMode ? parsed.taskId : undefined;
  const branch = acceptMode ? parsed.branch : undefined;
  const store = new SqliteStore(configuration.databasePath);
  const memory = new SqliteMemoryStore(configuration.memoryPath);
  const artifacts = new RegisteredArtifactStore(
    new FileArtifactStore(configuration.artifactRoot),
    store,
  );
  const worktrees = new GitWorktreeWorkspaceProvider(
    process.cwd(),
    configuration.workspaceRoot,
  );
  const basePlanner = localDemo
    ? localPlanner
    : new CodexCliPlanningAgent({
        command: configuration.codex.command,
        cwd: process.cwd(),
        ...(configuration.codex.model === undefined
          ? {}
          : { model: configuration.codex.model }),
        sandbox: configuration.codex.sandbox,
        timeoutMs: configuration.codex.timeoutMs,
      });
  const planner = new DecisionAwarePlanningAgent(basePlanner, memory);
  const builder = new CodexCliPlanningAgent({
    command: configuration.codex.command,
    cwd: process.cwd(),
    descriptor: {
      id: "builder-codex",
      name: "Codex CLI builder",
      capabilities: ["coding"],
      providerId: "codex-cli",
    },
    instructions: [
      "You are Conductor's implementation specialist.",
      "Work only inside the provided isolated Git worktree.",
      "Implement the requested change, run proportionate validation, and summarize files changed.",
      "Do not commit, push, open pull requests, deploy, access secrets, or modify external systems.",
    ].join("\n"),
    resolveCwd: async (task) => await worktrees.create(task.id),
    ...(configuration.codex.model === undefined
      ? {}
      : { model: configuration.codex.model }),
    sandbox: "workspace-write",
    timeoutMs: configuration.codex.timeoutMs,
  });
  const reviewer = new CodexCliPlanningAgent({
    command: configuration.codex.command,
    cwd: process.cwd(),
    descriptor: {
      id: "reviewer-codex",
      name: "Codex CLI reviewer",
      capabilities: ["code_review"],
      providerId: "codex-cli",
    },
    instructions: [
      "Review the uncommitted builder changes for correctness, regressions, security, and missing tests.",
      "Report only actionable findings, prioritized by severity, with file and line references.",
      "Do not modify files. If there are no findings, say so and identify residual testing risks.",
    ].join("\n"),
    resolveCwd: async (task) => {
      const linkedTaskId = task.metadata.sourceTaskId;
      if (typeof linkedTaskId !== "string") {
        throw new Error("Review task is missing sourceTaskId.");
      }
      return await worktrees.open(linkedTaskId);
    },
    mode: "review-uncommitted",
    ...(configuration.codex.model === undefined
      ? {}
      : { model: configuration.codex.model }),
    sandbox: "read-only",
    timeoutMs: configuration.codex.timeoutMs,
  });
  const workspaceManager = new WorkspaceLifecycleAgent(
    worktrees,
    async (taskId) => await store.getLatestReview(taskId),
  );
  const taskQuery = new TaskQueryAgent(store);
  const workflowQuery = new WorkflowQueryAgent(store);
  const draftPrProposal = new DraftPullRequestProposalAgent(
    worktrees,
    store,
    artifacts,
    async (taskId) => await store.getLatestReview(taskId),
  );
  const sharedMemory = new MemoryAgent(memory);
  const memoryContentSha256 =
    rememberMode || decideMode ? sharedMemory.stage(parsed.content) : undefined;
  const agents = [
    planner,
    builder,
    reviewer,
    workspaceManager,
    taskQuery,
    workflowQuery,
    draftPrProposal,
    sharedMemory,
  ];
  const activePolicies = (await store.listRoutingPolicyVersions(200)).filter(
    (policy) => policy.status === "active",
  );
  const availableAgentIds = new Set(agents.map((agent) => agent.descriptor.id));
  for (const policy of activePolicies) {
    if (!availableAgentIds.has(policy.agentId)) {
      throw new Error(
        `Active routing policy version ${policy.version} references unavailable agent '${policy.agentId}'.`,
      );
    }
  }
  const overriddenCapabilities = new Set(
    activePolicies.map((policy) => policy.capability),
  );
  const routingRules = [
    ...configuration.routing.rules.filter(
      (rule) => !overriddenCapabilities.has(rule.capability),
    ),
    ...activePolicies.map((policy) => ({
      capability: policy.capability,
      agentId: policy.agentId,
      priority: Number.MAX_SAFE_INTEGER,
    })),
  ];
  const routingPolicyVersion =
    activePolicies.length === 0
      ? configuration.routing.policyVersion
      : `${configuration.routing.policyVersion}+active:${activePolicies
          .map((policy) => policy.version)
          .sort((left, right) => left - right)
          .join(",")}`;
  const conductor = new Conductor({
    agents,
    approvals: new InteractiveApprovalProvider(),
    router: new DeterministicTaskRouter(routingRules, routingPolicyVersion),
    tasks: store,
    audit: store,
    executions: store,
    traces: store,
    metrics: store,
    budgets: store,
    budgetPolicy: configuration.budgets,
  });

  const suppliedGoal =
    parsed.kind === "plan" || parsed.kind === "build" || parsed.kind === "run"
      ? parsed.goal
      : parsed.kind === "review"
        ? (parsed.focus ?? "")
        : "";
  const goal = reviewMode
    ? `Review builder task ${String(sourceTaskId)}${suppliedGoal.length > 0 ? ` with focus: ${suppliedGoal}` : ""}`
    : listMode
      ? "List managed builder workspaces"
      : tasksMode
        ? `List the ${parsed.limit} most recent tasks`
        : showMode
          ? `Show durable details for task ${String(queryTaskId)}`
          : workflowShowMode
            ? `Show durable workflow ${String(queryWorkflowId)}`
            : workflowReconcileMode
              ? `Reconcile stale steps in workflow ${String(reconcileWorkflowId)}`
              : cancelMode
                ? `Cancel task ${String(cancellationTaskId)}`
                : inspectMode
                  ? `Inspect builder workspace ${String(workspaceTaskId)}`
                  : acceptMode
                    ? `Accept builder workspace ${String(workspaceTaskId)} as branch ${String(branch)}`
                    : discardMode
                      ? `Permanently discard builder workspace ${String(workspaceTaskId)}`
                      : proposePrMode
                        ? `Approve draft pull request '${parsed.title}' from builder ${parsed.taskId} into ${parsed.baseBranch}`
                        : rememberMode
                          ? `Remember approved knowledge from ${parsed.source}`
                          : decideMode
                            ? `Store approved decision from ${parsed.sourceUri}`
                            : recallMode
                              ? `Recall shared memory for '${parsed.query}'`
                              : redactMemoryMode
                                ? `Redact memory ${parsed.entryId}: ${parsed.reason}`
                                : deleteMemoryMode
                                  ? `Delete memory ${parsed.entryId}: ${parsed.reason}`
                                  : pruneMemoryMode
                                    ? `Prune memory expired by ${parsed.asOf ?? "now"}`
                                    : memoryConflictsMode
                                      ? "Find conflicting active memory values"
                                      : suppliedGoal ||
                                        "Plan the Conductor MVP";
  const capability = buildMode
    ? "coding"
    : reviewMode
      ? "code_review"
      : listMode
        ? "workspace_list"
        : tasksMode
          ? "task_list"
          : showMode
            ? "task_show"
            : workflowShowMode
              ? "workflow_show"
              : workflowReconcileMode
                ? "workflow_reconcile"
                : cancelMode
                  ? "task_cancel"
                  : inspectMode
                    ? "workspace_inspect"
                    : acceptMode
                      ? "workspace_accept"
                      : discardMode
                        ? "workspace_discard"
                        : proposePrMode
                          ? "draft_pr_proposal"
                          : rememberMode
                            ? "memory_remember"
                            : decideMode
                              ? "memory_decide"
                              : recallMode
                                ? "memory_recall"
                                : redactMemoryMode
                                  ? "memory_redact"
                                  : deleteMemoryMode
                                    ? "memory_delete"
                                    : pruneMemoryMode
                                      ? "memory_prune"
                                      : memoryConflictsMode
                                        ? "memory_contradictions"
                                        : "planning";
  const retrySafe = new Set([
    "planning",
    "code_review",
    "workspace_list",
    "workspace_inspect",
    "task_list",
    "task_show",
    "workflow_show",
    "memory_recall",
    "memory_contradictions",
  ]).has(capability);
  let response: Readonly<Record<string, unknown>>;
  if (cancelMode) {
    const cancellation = await conductor.cancelTask(
      parsed.taskId,
      "operator:cli",
    );
    response = {
      cancellation,
      audit: await store.list(parsed.taskId),
    };
  } else if (workflowMode) {
    const workflow = await new EngineeringWorkflow(conductor, store).run(
      suppliedGoal,
      parsed.idempotencyKey,
    );
    const [builderDetails, reviewDetails, workspace] = await Promise.all([
      store.getTaskDetails(workflow.builderTask.id),
      store.getTaskDetails(workflow.reviewTask.id),
      worktrees.inspect(workflow.builderTask.id),
    ]);
    if (builderDetails === undefined || reviewDetails === undefined) {
      throw new Error("Workflow evidence is missing durable task details.");
    }
    const evidence = await artifacts.putJson(
      `${workflow.builderTask.id}.review-evidence`,
      {
        schemaVersion: 1,
        kind: "conductor.engineering-review-evidence",
        generatedAt: workflow.reviewExecution.completedAt,
        workflow: {
          builderTaskId: workflow.builderTask.id,
          reviewTaskId: workflow.reviewTask.id,
        },
        workspace,
        builder: builderDetails,
        review: reviewDetails,
        operatorDecision: "awaiting_operator",
        prohibitedAutomaticActions: ["commit", "merge", "push", "deploy"],
      },
      workflow.builderTask.id,
    );
    response = {
      workflow,
      evidence,
      builderAudit: await store.list(workflow.builderTask.id),
      reviewAudit: await store.list(workflow.reviewTask.id),
      decision: {
        status: "awaiting_operator",
        workspaceId: workflow.builderTask.id,
        next: [
          `npm run dev -- --inspect ${workflow.builderTask.id}`,
          `npm run dev -- --accept ${workflow.builderTask.id} conductor/<branch>`,
          `npm run dev -- --discard ${workflow.builderTask.id}`,
        ],
      },
    };
  } else {
    const task = await conductor.createTask({
      ...(parsed.idempotencyKey === undefined
        ? {}
        : { idempotencyKey: parsed.idempotencyKey }),
      goal,
      capability,
      risk:
        buildMode ||
        acceptMode ||
        discardMode ||
        proposePrMode ||
        workflowReconcileMode ||
        redactMemoryMode ||
        deleteMemoryMode ||
        pruneMemoryMode
          ? "high"
          : rememberMode || decideMode
            ? "medium"
            : "low",
      metadata: {
        ...(retrySafe ? { retrySafe: true } : {}),
        ...(buildMode
          ? { effects: ["create_detached_worktree", "write_workspace_files"] }
          : reviewMode
            ? {
                sourceTaskId,
                effects: ["read_builder_worktree", "produce_review"],
              }
            : inspectMode
              ? {
                  sourceTaskId: workspaceTaskId,
                  effects: ["read_workspace_diff"],
                }
              : tasksMode
                ? {
                    limit: parsed.limit,
                    effects: ["read_task_history"],
                  }
                : showMode
                  ? {
                      targetTaskId: queryTaskId,
                      effects: ["read_task_details"],
                    }
                  : workflowShowMode
                    ? {
                        workflowId: queryWorkflowId,
                        effects: ["read_workflow_graph"],
                      }
                    : workflowReconcileMode
                      ? {
                          workflowId: reconcileWorkflowId,
                          ...(parsed.asOf === undefined
                            ? {}
                            : { asOf: parsed.asOf }),
                          effects: ["fail_stale_workflow_leases"],
                        }
                      : acceptMode
                        ? {
                            sourceTaskId: workspaceTaskId,
                            branch,
                            effects: [
                              "create_branch",
                              "attach_worktree_to_branch",
                            ],
                          }
                        : discardMode
                          ? {
                              sourceTaskId: workspaceTaskId,
                              effects: [
                                "force_remove_worktree",
                                "delete_uncommitted_changes",
                              ],
                            }
                          : proposePrMode
                            ? {
                                builderTaskId: parsed.taskId,
                                baseBranch: parsed.baseBranch,
                                title: parsed.title,
                                effects: [
                                  "approve_exact_draft_pr_proposal",
                                  "no_publication",
                                ],
                              }
                            : rememberMode
                              ? {
                                  source: parsed.source,
                                  contentSha256: memoryContentSha256,
                                  ...(parsed.expiresAt === undefined
                                    ? {}
                                    : { expiresAt: parsed.expiresAt }),
                                  effects: ["persist_shared_memory"],
                                }
                              : decideMode
                                ? {
                                    source: "operator-approved-decision",
                                    sourceUri: parsed.sourceUri,
                                    contentSha256: memoryContentSha256,
                                    effects: ["persist_approved_decision"],
                                  }
                                : recallMode
                                  ? {
                                      query: parsed.query,
                                      limit: 10,
                                      effects: ["read_shared_memory"],
                                    }
                                  : redactMemoryMode
                                    ? {
                                        entryId: parsed.entryId,
                                        reason: parsed.reason,
                                        effects: [
                                          "irreversibly_replace_memory_content",
                                        ],
                                      }
                                    : deleteMemoryMode
                                      ? {
                                          entryId: parsed.entryId,
                                          reason: parsed.reason,
                                          effects: [
                                            "permanently_delete_memory",
                                          ],
                                        }
                                      : pruneMemoryMode
                                        ? {
                                            ...(parsed.asOf === undefined
                                              ? {}
                                              : { asOf: parsed.asOf }),
                                            effects: [
                                              "permanently_delete_expired_memory",
                                            ],
                                          }
                                        : memoryConflictsMode
                                          ? {
                                              effects: [
                                                "read_memory_contradiction_candidates",
                                              ],
                                            }
                                          : {}),
      },
    });
    const result = await conductor.execute(task.id);
    response = { result, audit: await store.list(task.id) };
  }

  store.close();
  memory.close();
  return {
    mode: localDemo ? "local-demo" : "codex-cli",
    ...response,
  };
}
