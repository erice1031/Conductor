import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteStore } from "../src/sqlite.js";

describe("SqliteStore", () => {
  it("persists tasks and ordered audit events", async () => {
    const directory = mkdtempSync(join(tmpdir(), "conductor-test-"));
    const path = join(directory, "state.sqlite");
    const store = new SqliteStore(path);
    const creation = await store.create({
      goal: "Persist this task",
      capability: "planning",
      idempotencyKey: "persist-task",
    });
    const task = creation.task;
    expect(creation.created).toBe(true);
    const duplicate = await store.create({
      goal: "Persist this task",
      capability: "planning",
      idempotencyKey: "persist-task",
    });
    expect(duplicate).toEqual({ task, created: false });
    await expect(
      store.create({
        goal: "Different task",
        capability: "planning",
        idempotencyKey: "persist-task",
      }),
    ).rejects.toThrow("already bound to a different task");
    const concurrent = await Promise.all([
      store.create({
        goal: "Concurrent task",
        capability: "planning",
        idempotencyKey: "concurrent-task",
      }),
      store.create({
        goal: "Concurrent task",
        capability: "planning",
        idempotencyKey: "concurrent-task",
      }),
    ]);
    expect(concurrent.filter((result) => result.created)).toHaveLength(1);
    expect(new Set(concurrent.map((result) => result.task.id))).toHaveLength(1);
    expect(
      (await store.transitionStatus(task.id, ["pending"], "cancelled"))?.status,
    ).toBe("cancelled");
    expect(
      await store.transitionStatus(task.id, ["pending"], "running"),
    ).toBeUndefined();
    await store.append({
      taskId: task.id,
      type: "task.created",
      attributes: { capability: "planning" },
    });
    await store.save({
      taskId: task.id,
      agentId: "planner",
      output: { plan: ["one"] },
      startedAt: "2026-08-04T00:00:00.000Z",
      completedAt: "2026-08-04T00:00:01.000Z",
    });
    const root = await store.startSpan({
      taskId: task.id,
      name: "conductor.task.execute",
      attributes: { capability: "planning" },
    });
    const child = await store.startSpan({
      taskId: task.id,
      name: "conductor.agent.execute",
      traceId: root.traceId,
      parentSpanId: root.spanId,
    });
    await store.endSpan(child.spanId, "ok", { agentId: "planner" });
    await store.endSpan(root.spanId, "ok");
    await store.saveMetrics({
      taskId: task.id,
      agentId: "planner",
      outcome: "succeeded",
      latencyMs: 1000,
      providerId: "codex-cli",
      model: "account-default",
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      costStatus: "unavailable",
      costReason: "No pricing policy.",
      recordedAt: "2026-08-04T00:00:01.000Z",
    });
    store.close();

    const reopened = new SqliteStore(path);
    expect((await reopened.get(task.id))?.goal).toBe("Persist this task");
    expect((await reopened.get(task.id))?.idempotencyKey).toBe("persist-task");
    expect(
      (
        await reopened.create({
          goal: "Persist this task",
          capability: "planning",
          idempotencyKey: "persist-task",
        })
      ).created,
    ).toBe(false);
    expect((await reopened.list(task.id)).map((event) => event.type)).toEqual([
      "task.created",
    ]);
    expect((await reopened.getExecution(task.id))?.output).toEqual({
      plan: ["one"],
    });
    expect((await reopened.listTasks(10)).map((item) => item.id)).toContain(
      task.id,
    );
    const details = await reopened.getTaskDetails(task.id);
    expect(details?.task.goal).toBe("Persist this task");
    expect(details?.execution?.agentId).toBe("planner");
    expect(details?.audit.map((event) => event.type)).toEqual(["task.created"]);
    expect(details?.spans).toHaveLength(2);
    expect(details?.spans[0]?.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(details?.spans[0]?.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(details?.spans[1]?.parentSpanId).toBe(details?.spans[0]?.spanId);
    expect(details?.spans.every((span) => span.status === "ok")).toBe(true);
    expect(details?.metrics?.latencyMs).toBe(1000);
    expect(details?.metrics?.usage?.totalTokens).toBe(15);
    expect(details?.metrics?.costStatus).toBe("unavailable");
    await expect(reopened.listTasks(0)).rejects.toThrow(
      "Task history limit must be between 1 and 200",
    );
    reopened.close();
  });

  it("projects durable attention events into bounded notifications", async () => {
    const store = new SqliteStore(":memory:");
    const task = (
      await store.create({
        goal: "Review a production deployment",
        capability: "planning",
        risk: "high",
      })
    ).task;
    await store.append({
      taskId: task.id,
      type: "approval.requested",
      attributes: { summary: "Approval is required." },
      occurredAt: "2026-08-04T12:00:00.000Z",
    });
    await store.append({
      taskId: task.id,
      type: "task.failed",
      attributes: { error: "Provider unavailable." },
      occurredAt: "2026-08-04T12:01:00.000Z",
    });
    await store.append({
      taskId: task.id,
      type: "task.routed",
      attributes: {},
      occurredAt: "2026-08-04T12:02:00.000Z",
    });

    expect(await store.listNotifications(10)).toEqual([
      expect.objectContaining({
        sourceEventId: expect.any(String),
        kind: "task_failed",
        severity: "critical",
        subject: "Task failed",
        message: task.goal,
        taskId: task.id,
      }),
      expect.objectContaining({
        kind: "approval_required",
        severity: "warning",
        subject: "Approval required",
        taskId: task.id,
      }),
    ]);
    await expect(store.listNotifications(201)).rejects.toThrow(
      "Notification limit must be between 1 and 200",
    );
    store.close();
  });

  it("builds provider scorecards and advisory routing candidates", async () => {
    const store = new SqliteStore(":memory:");
    for (const provider of ["reliable-cli", "less-reliable-cli"]) {
      for (let index = 0; index < 5; index += 1) {
        const task = (
          await store.create({
            goal: `${provider} planning sample ${index}`,
            capability: "planning",
          })
        ).task;
        const succeeded = provider === "reliable-cli" || index < 3;
        await store.saveMetrics({
          taskId: task.id,
          agentId: `${provider}-planner`,
          providerId: provider,
          outcome: succeeded ? "succeeded" : "failed",
          latencyMs: provider === "reliable-cli" ? 400 : 800,
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
          estimatedCostUsd: 0.01,
          costStatus: "estimated",
          costReason: "Test pricing.",
          recordedAt: `2026-08-04T12:00:0${index}.000Z`,
        });
        if (index < 3) {
          await store.saveQualityEvaluation({
            taskId: task.id,
            evaluatorId: `independent-reviewer-${index}`,
            score: provider === "reliable-cli" ? 0.9 : 0.6,
            summary: "Independent benchmark evaluation.",
            recordedAt: `2026-08-04T12:10:0${index}.000Z`,
          });
        }
      }
    }
    const isolated = (
      await store.create({
        goal: "Review sample",
        capability: "code_review",
      })
    ).task;
    await store.saveMetrics({
      taskId: isolated.id,
      agentId: "reviewer",
      providerId: "reliable-cli",
      outcome: "succeeded",
      latencyMs: 300,
      costStatus: "unavailable",
      costReason: "No pricing.",
      recordedAt: "2026-08-04T12:01:00.000Z",
    });
    const stale = (
      await store.create({
        goal: "Stale planning sample",
        capability: "planning",
      })
    ).task;
    await store.saveMetrics({
      taskId: stale.id,
      agentId: "reliable-cli-planner",
      providerId: "reliable-cli",
      outcome: "failed",
      latencyMs: 9_999,
      costStatus: "unavailable",
      costReason: "Old evidence.",
      recordedAt: "2025-01-01T00:00:00.000Z",
    });

    expect(await store.listProviderScorecards(10)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: "reliable-cli",
          capability: "planning",
          executions: 5,
          succeeded: 5,
          successRate: 1,
          averageLatencyMs: 400,
          totalTokens: 75,
          costedExecutions: 5,
          qualitySamples: 3,
          averageQualityScore: 0.9,
        }),
        expect.objectContaining({
          providerId: "less-reliable-cli",
          capability: "planning",
          executions: 5,
          succeeded: 3,
          successRate: 0.6,
        }),
      ]),
    );
    expect(await store.listRoutingRecommendations(10)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          capability: "planning",
          status: "candidate",
          recommendedProviderId: "reliable-cli",
          recommendedAgentId: "reliable-cli-planner",
        }),
        expect.objectContaining({
          capability: "code_review",
          status: "insufficient_evidence",
        }),
      ]),
    );
    const proposal = await store.proposeControlAction(
      "routing_policy_stage",
      "planning/reliable-cli/reliable-cli-planner",
      "operator",
    );
    const staged = await store.confirmControlAction(
      proposal.action.id,
      proposal.confirmationPhrase,
    );
    expect(staged.resultPolicyVersion).toBe(2);
    expect(await store.listRoutingPolicyVersions(10)).toEqual([
      expect.objectContaining({
        version: 2,
        status: "staged",
        capability: "planning",
        providerId: "reliable-cli",
        agentId: "reliable-cli-planner",
        sourceActionId: proposal.action.id,
      }),
    ]);
    const activation = await store.proposeControlAction(
      "routing_policy_activate",
      "2",
      "operator",
    );
    await store.confirmControlAction(
      activation.action.id,
      activation.confirmationPhrase,
    );
    expect(await store.listRoutingPolicyVersions(10)).toEqual([
      expect.objectContaining({ version: 2, status: "active" }),
    ]);
    const rollback = await store.proposeControlAction(
      "routing_policy_rollback",
      "2",
      "operator",
    );
    await store.confirmControlAction(
      rollback.action.id,
      rollback.confirmationPhrase,
    );
    expect(await store.listRoutingPolicyVersions(10)).toEqual([
      expect.objectContaining({ version: 2, status: "rolled_back" }),
    ]);
    await expect(
      store.proposeControlAction(
        "routing_policy_stage",
        "planning/less-reliable-cli/less-reliable-cli-planner",
        "operator",
      ),
    ).rejects.toThrow("not the current evidence-backed candidate");
    store.close();
  });

  it("persists acyclic workflow graphs and schedules dependency-ready steps", async () => {
    const path = join(
      mkdtempSync(join(tmpdir(), "conductor-workflow-")),
      "state.sqlite",
    );
    const store = new SqliteStore(path);
    const research = (
      await store.create({ goal: "Research", capability: "research" })
    ).task;
    const security = (
      await store.create({ goal: "Review security", capability: "security" })
    ).task;
    const build = (await store.create({ goal: "Build", capability: "coding" }))
      .task;
    const workflow = await store.createWorkflow({
      idempotencyKey: "workflow:1",
      name: "research-security-build",
      steps: [
        {
          key: "research",
          taskId: research.id,
          access: "read",
          concurrencyKey: "project",
        },
        {
          key: "security",
          taskId: security.id,
          access: "read",
          concurrencyKey: "project",
        },
        {
          key: "build",
          taskId: build.id,
          access: "write",
          concurrencyKey: "project",
          dependsOn: ["research", "security"],
        },
      ],
      metadata: { owner: "operator" },
    });

    expect(
      (await store.scheduleReadySteps(workflow.id)).map((step) => step.key),
    ).toEqual(["research", "security"]);
    expect(await store.scheduleReadySteps(workflow.id)).toEqual([]);
    await store.transitionWorkflowStep(
      workflow.id,
      "research",
      ["ready"],
      "running",
    );
    await store.transitionWorkflowStep(
      workflow.id,
      "research",
      ["running"],
      "succeeded",
    );
    expect(await store.scheduleReadySteps(workflow.id)).toEqual([]);
    await store.transitionWorkflowStep(
      workflow.id,
      "security",
      ["ready"],
      "running",
    );
    await store.transitionWorkflowStep(
      workflow.id,
      "security",
      ["running"],
      "succeeded",
    );
    expect(
      (await store.scheduleReadySteps(workflow.id)).map((step) => step.key),
    ).toEqual(["build"]);
    await store.transitionWorkflowStep(
      workflow.id,
      "build",
      ["ready"],
      "running",
    );
    const completed = await store.transitionWorkflowStep(
      workflow.id,
      "build",
      ["running"],
      "succeeded",
    );
    expect(completed.status).toBe("succeeded");
    expect(
      (
        await store.createWorkflow({
          idempotencyKey: "workflow:1",
          name: "research-security-build",
          steps: [
            {
              key: "research",
              taskId: research.id,
              access: "read",
              concurrencyKey: "project",
            },
            {
              key: "security",
              taskId: security.id,
              access: "read",
              concurrencyKey: "project",
            },
            {
              key: "build",
              taskId: build.id,
              access: "write",
              concurrencyKey: "project",
              dependsOn: ["research", "security"],
            },
          ],
          metadata: { owner: "operator" },
        })
      ).id,
    ).toBe(workflow.id);
    store.close();

    const reopened = new SqliteStore(path);
    expect((await reopened.getWorkflow(workflow.id))?.status).toBe("succeeded");
    await expect(
      reopened.createWorkflow({
        name: "cycle",
        steps: [
          { key: "a", taskId: research.id, dependsOn: ["b"] },
          { key: "b", taskId: security.id, dependsOn: ["a"] },
        ],
      }),
    ).rejects.toThrow("contains a cycle");
    reopened.close();
  });

  it("serializes writes and prevents later reads from bypassing a waiting writer", async () => {
    const store = new SqliteStore(":memory:");
    const taskIds: string[] = [];
    for (const goal of ["first read", "write", "later read"]) {
      taskIds.push((await store.create({ goal, capability: "test" })).task.id);
    }
    const workflow = await store.createWorkflow({
      name: "fair-resource-access",
      steps: [
        {
          key: "read-first",
          taskId: taskIds[0]!,
          access: "read",
          concurrencyKey: "repository",
        },
        {
          key: "write",
          taskId: taskIds[1]!,
          access: "write",
          concurrencyKey: "repository",
        },
        {
          key: "read-later",
          taskId: taskIds[2]!,
          access: "read",
          concurrencyKey: "repository",
        },
      ],
    });

    expect(
      (await store.scheduleReadySteps(workflow.id)).map((step) => step.key),
    ).toEqual(["read-first"]);
    await store.transitionWorkflowStep(
      workflow.id,
      "read-first",
      ["ready"],
      "running",
    );
    expect(await store.scheduleReadySteps(workflow.id)).toEqual([]);
    await store.transitionWorkflowStep(
      workflow.id,
      "read-first",
      ["running"],
      "succeeded",
    );
    expect(
      (await store.scheduleReadySteps(workflow.id)).map((step) => step.key),
    ).toEqual(["write"]);
    await store.transitionWorkflowStep(
      workflow.id,
      "write",
      ["ready"],
      "running",
    );
    expect(await store.scheduleReadySteps(workflow.id)).toEqual([]);
    await store.transitionWorkflowStep(
      workflow.id,
      "write",
      ["running"],
      "succeeded",
    );
    expect(
      (await store.scheduleReadySteps(workflow.id)).map((step) => step.key),
    ).toEqual(["read-later"]);
    store.close();
  });

  it("reconciles expired leases and permits only bounded read retries", async () => {
    let now = new Date("2026-08-04T12:00:00.000Z");
    const store = new SqliteStore(":memory:", () => now);
    const first = (
      await store.create({ goal: "Review once", capability: "review" })
    ).task;
    const replacement = (
      await store.create({ goal: "Review again", capability: "review" })
    ).task;
    const workflow = await store.createWorkflow({
      name: "recover-review",
      steps: [
        {
          key: "review",
          taskId: first.id,
          access: "read",
          concurrencyKey: "repository",
          maxAttempts: 2,
        },
      ],
    });

    await store.scheduleReadySteps(workflow.id);
    const claimed = await store.claimWorkflowStep(
      workflow.id,
      "review",
      "test-worker",
      1_000,
    );
    expect(claimed.steps[0]).toMatchObject({
      status: "running",
      attempt: 1,
      maxAttempts: 2,
      leaseOwner: "test-worker",
      leaseExpiresAt: "2026-08-04T12:00:01.000Z",
    });
    now = new Date("2026-08-04T12:00:00.999Z");
    expect((await store.reconcileWorkflow(workflow.id)).steps[0]?.status).toBe(
      "running",
    );
    now = new Date("2026-08-04T12:00:01.000Z");
    const reconciled = await store.reconcileWorkflow(workflow.id);
    expect(reconciled.status).toBe("failed");
    expect(reconciled.steps[0]?.leaseOwner).toBeUndefined();
    expect(reconciled.steps[0]?.status).toBe("failed");

    const retried = await store.retryReadOnlyWorkflowStep(
      workflow.id,
      "review",
      replacement.id,
    );
    expect(retried.status).toBe("running");
    expect(retried.steps[0]).toMatchObject({
      taskId: replacement.id,
      initialTaskId: first.id,
      status: "pending",
      attempt: 2,
      maxAttempts: 2,
    });
    await store.scheduleReadySteps(workflow.id);
    await store.claimWorkflowStep(workflow.id, "review", "test-worker", 1_000);
    await store.transitionWorkflowStep(
      workflow.id,
      "review",
      ["running"],
      "failed",
    );
    await expect(
      store.retryReadOnlyWorkflowStep(
        workflow.id,
        "review",
        (await store.create({ goal: "Third review", capability: "review" }))
          .task.id,
      ),
    ).rejects.toThrow("not eligible for a read-only retry");

    const write = (
      await store.create({ goal: "Mutate repository", capability: "write" })
    ).task;
    await expect(
      store.createWorkflow({
        name: "unsafe-write-retry",
        steps: [
          {
            key: "write",
            taskId: write.id,
            access: "write",
            maxAttempts: 2,
          },
        ],
      }),
    ).rejects.toThrow("cannot be automatically retried");
    store.close();
  });

  it("atomically reserves and settles durable scoped budgets", async () => {
    const store = new SqliteStore(":memory:");
    const first = (
      await store.create({ goal: "First", capability: "planning" })
    ).task;
    const second = (
      await store.create({ goal: "Second", capability: "planning" })
    ).task;
    await store.reserveBudget(first.id, [
      {
        kind: "agent",
        id: "planner",
        limit: { maxExecutions: 1, maxTokens: 100 },
      },
      {
        kind: "provider",
        id: "codex-cli",
        limit: { maxExecutions: 10 },
      },
    ]);
    await store.settleBudget(first.id, 75, 1_250);
    expect(await store.listBudgetCharges(first.id)).toEqual([
      expect.objectContaining({
        kind: "agent",
        scopeId: "planner",
        tokens: 75,
        durationMs: 1_250,
      }),
      expect.objectContaining({
        kind: "provider",
        scopeId: "codex-cli",
        tokens: 75,
        durationMs: 1_250,
      }),
    ]);

    await expect(
      store.reserveBudget(second.id, [
        {
          kind: "task",
          id: second.id,
          limit: { maxExecutions: 1 },
        },
        {
          kind: "agent",
          id: "planner",
          limit: { maxExecutions: 1, maxTokens: 100 },
        },
      ]),
    ).rejects.toThrow("Budget exhausted for agent 'planner'");
    expect(await store.listBudgetCharges(second.id)).toEqual([]);
    store.close();
  });

  it("requires exact durable confirmation for task and workflow controls", async () => {
    const store = new SqliteStore(":memory:");
    const task = (
      await store.create({ goal: "Cancelable", capability: "planning" })
    ).task;
    const cancellation = await store.proposeControlAction(
      "task_cancel",
      task.id,
      "operator",
    );
    await expect(
      store.confirmControlAction(cancellation.action.id, "wrong phrase"),
    ).rejects.toThrow("does not match");
    expect((await store.get(task.id))?.status).toBe("pending");
    await store.confirmControlAction(
      cancellation.action.id,
      cancellation.confirmationPhrase,
    );
    expect((await store.get(task.id))?.status).toBe("cancelled");
    expect(
      (await store.list(task.id)).some(
        (event) =>
          event.type === "task.cancelled" &&
          event.attributes.source === "mission-control",
      ),
    ).toBe(true);

    const workflowTask = (
      await store.create({ goal: "Workflow step", capability: "planning" })
    ).task;
    const workflow = await store.createWorkflow({
      name: "pausable",
      steps: [{ key: "step", taskId: workflowTask.id }],
    });
    await store.scheduleReadySteps(workflow.id);
    const pause = await store.proposeControlAction(
      "workflow_pause",
      workflow.id,
      "operator",
    );
    await store.confirmControlAction(pause.action.id, pause.confirmationPhrase);
    expect((await store.getWorkflow(workflow.id))?.status).toBe("paused");
    expect((await store.getWorkflow(workflow.id))?.steps[0]?.status).toBe(
      "pending",
    );
    expect(await store.scheduleReadySteps(workflow.id)).toEqual([]);

    const resume = await store.proposeControlAction(
      "workflow_resume",
      workflow.id,
      "operator",
    );
    await store.confirmControlAction(
      resume.action.id,
      resume.confirmationPhrase,
    );
    expect((await store.getWorkflow(workflow.id))?.status).toBe("running");
    expect(await store.scheduleReadySteps(workflow.id)).toHaveLength(1);

    const failed = (
      await store.create({
        goal: "Retry safely",
        capability: "planning",
        metadata: { retrySafe: true },
      })
    ).task;
    await store.updateStatus(failed.id, "failed");
    const retry = await store.proposeControlAction(
      "task_retry",
      failed.id,
      "operator",
    );
    const confirmedRetry = await store.confirmControlAction(
      retry.action.id,
      retry.confirmationPhrase,
    );
    expect(confirmedRetry.resultTaskId).toBeDefined();
    expect(await store.get(confirmedRetry.resultTaskId!)).toMatchObject({
      goal: failed.goal,
      capability: failed.capability,
      status: "pending",
      metadata: expect.objectContaining({
        retrySafe: true,
        retryOfTaskId: failed.id,
        retryRootTaskId: failed.id,
        controlRetryAttempt: 1,
      }),
    });
    expect(
      (await store.list(failed.id)).some(
        (event) => event.type === "task.retry_queued",
      ),
    ).toBe(true);

    const unsafe = (
      await store.create({ goal: "Unsafe retry", capability: "coding" })
    ).task;
    await store.updateStatus(unsafe.id, "failed");
    await expect(
      store.proposeControlAction("task_retry", unsafe.id, "operator"),
    ).rejects.toThrow("not an explicitly retry-safe terminal task");

    const succeeded = (
      await store.create({
        goal: "Replay evidence",
        capability: "planning",
      })
    ).task;
    await store.updateStatus(succeeded.id, "succeeded");
    await store.save({
      taskId: succeeded.id,
      agentId: "planner",
      output: { result: "stored" },
      startedAt: "2026-08-04T12:00:00.000Z",
      completedAt: "2026-08-04T12:00:01.000Z",
    });
    const replay = await store.proposeControlAction(
      "task_replay",
      succeeded.id,
      "operator",
    );
    await store.confirmControlAction(
      replay.action.id,
      replay.confirmationPhrase,
    );
    expect(await store.getExecution(succeeded.id)).toMatchObject({
      output: { result: "stored" },
    });
    expect(
      (await store.list(succeeded.id)).some(
        (event) =>
          event.type === "task.execution_replayed" &&
          event.attributes.agentInvoked === false,
      ),
    ).toBe(true);
    store.close();
  });
});
