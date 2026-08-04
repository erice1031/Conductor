import { afterEach, describe, expect, it } from "vitest";
import { SqliteStore } from "../../../packages/adapters/src/sqlite.js";
import { MissionControlServer } from "../src/server.js";

const token = "test-control-token-with-at-least-32-bytes";
let active:
  | { readonly server: MissionControlServer; readonly store: SqliteStore }
  | undefined;

afterEach(async () => {
  await active?.server.close();
  active?.store.close();
  active = undefined;
});

describe("MissionControlServer", () => {
  it("serves a data-free shell and protects every operational endpoint", async () => {
    const store = new SqliteStore(":memory:");
    const task = (
      await store.create({ goal: "Inspect operations", capability: "planning" })
    ).task;
    await store.updateStatus(task.id, "awaiting_approval");
    await store.append({
      taskId: task.id,
      type: "approval.requested",
      attributes: { summary: "Inspect operations." },
    });
    await store.saveMetrics({
      taskId: task.id,
      agentId: "planner",
      providerId: "codex-cli",
      outcome: "failed",
      latencyMs: 500,
      costStatus: "unavailable",
      costReason: "No pricing policy.",
      recordedAt: "2026-08-04T12:00:00.000Z",
    });
    await store.registerArtifact(
      {
        id: "inspection-evidence",
        mediaType: "application/json",
        uri: "/tmp/inspection-evidence.json",
        sha256: "a".repeat(64),
        sizeBytes: 42,
        createdAt: "2026-08-04T12:00:00.000Z",
      },
      task.id,
    );
    await store.createWorkflow({
      name: "inspection",
      steps: [{ key: "inspect", taskId: task.id }],
    });
    const server = new MissionControlServer({ port: 0, token, store });
    active = { server, store };
    const address = await server.start();
    const base = `http://${address.host}:${address.port}`;

    const shell = await fetch(base);
    expect(shell.status).toBe(200);
    expect(await shell.text()).toContain("Mission Control");
    expect(shell.headers.get("content-security-policy")).toContain(
      "default-src 'self'",
    );

    const unauthorized = await fetch(`${base}/api/tasks`);
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get("www-authenticate")).toContain("Bearer");
    expect(
      await fetch(`${base}/api/tasks`, {
        headers: { Authorization: "Bearer wrong-token" },
      }),
    ).toHaveProperty("status", 401);

    const headers = { Authorization: `Bearer ${token}` };
    const tasks = await fetch(`${base}/api/tasks?limit=10`, { headers });
    expect(tasks.status).toBe(200);
    expect((await tasks.json()) as unknown).toEqual([
      expect.objectContaining({ id: task.id, goal: "Inspect operations" }),
    ]);
    const details = await fetch(`${base}/api/tasks/${task.id}`, { headers });
    expect(details.status).toBe(200);
    expect((await details.json()) as { budgetCharges: unknown[] }).toEqual(
      expect.objectContaining({ budgetCharges: [] }),
    );
    const workflows = await fetch(`${base}/api/workflows`, { headers });
    expect(workflows.status).toBe(200);
    expect((await workflows.json()) as unknown[]).toHaveLength(1);
    const approvals = await fetch(`${base}/api/approvals`, { headers });
    expect((await approvals.json()) as unknown).toEqual([
      expect.objectContaining({ id: task.id, status: "awaiting_approval" }),
    ]);
    const artifacts = await fetch(`${base}/api/artifacts`, { headers });
    expect((await artifacts.json()) as unknown).toEqual([
      expect.objectContaining({
        id: "inspection-evidence",
        ownerTaskId: task.id,
      }),
    ]);
    const agents = await fetch(`${base}/api/agents`, { headers });
    expect((await agents.json()) as unknown).toEqual([
      expect.objectContaining({
        agentId: "planner",
        providerId: "codex-cli",
        status: "degraded",
      }),
    ]);
    const notifications = await fetch(`${base}/api/notifications`, { headers });
    expect((await notifications.json()) as unknown).toEqual([
      expect.objectContaining({
        kind: "approval_required",
        taskId: task.id,
      }),
    ]);
    const scorecards = await fetch(`${base}/api/provider-scorecards`, {
      headers,
    });
    expect((await scorecards.json()) as unknown).toEqual([
      expect.objectContaining({
        providerId: "codex-cli",
        capability: "planning",
        executions: 1,
      }),
    ]);
    const recommendations = await fetch(`${base}/api/routing-recommendations`, {
      headers,
    });
    expect((await recommendations.json()) as unknown).toEqual([
      expect.objectContaining({
        capability: "planning",
        status: "insufficient_evidence",
      }),
    ]);
    const proposalResponse = await fetch(`${base}/api/actions`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ type: "task_cancel", targetId: task.id }),
    });
    expect(proposalResponse.status).toBe(201);
    const proposal = (await proposalResponse.json()) as {
      action: { id: string };
      confirmationPhrase: string;
    };
    const confirmation = await fetch(
      `${base}/api/actions/${proposal.action.id}/confirm`,
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationPhrase: proposal.confirmationPhrase,
        }),
      },
    );
    expect(confirmation.status).toBe(200);
    expect((await store.get(task.id))?.status).toBe("cancellation_requested");
  });

  it("rejects weak tokens, invalid limits, writes, and missing resources", async () => {
    const store = new SqliteStore(":memory:");
    expect(() => new MissionControlServer({ token: "short", store })).toThrow(
      "at least 32 bytes",
    );
    expect(
      () => new MissionControlServer({ host: "0.0.0.0", token, store }),
    ).toThrow("must bind to a loopback host");
    const server = new MissionControlServer({ port: 0, token, store });
    active = { server, store };
    const address = await server.start();
    const base = `http://${address.host}:${address.port}`;
    const headers = { Authorization: `Bearer ${token}` };

    expect(
      await fetch(`${base}/api/tasks?limit=201`, { headers }),
    ).toHaveProperty("status", 400);
    expect(
      await fetch(`${base}/api/tasks/missing`, { headers }),
    ).toHaveProperty("status", 404);
    expect(
      await fetch(`${base}/api/tasks`, { method: "POST", headers }),
    ).toHaveProperty("status", 405);
  });

  it("queues explicitly safe retries and replays only stored evidence", async () => {
    const store = new SqliteStore(":memory:");
    const failed = (
      await store.create({
        goal: "Retry inspection",
        capability: "planning",
        metadata: { retrySafe: true },
      })
    ).task;
    await store.updateStatus(failed.id, "failed");
    const succeeded = (
      await store.create({
        goal: "Replay inspection",
        capability: "planning",
      })
    ).task;
    await store.updateStatus(succeeded.id, "succeeded");
    await store.save({
      taskId: succeeded.id,
      agentId: "planner",
      output: { result: "durable evidence" },
      startedAt: "2026-08-04T12:00:00.000Z",
      completedAt: "2026-08-04T12:00:01.000Z",
    });

    const server = new MissionControlServer({ port: 0, token, store });
    active = { server, store };
    const address = await server.start();
    const base = `http://${address.host}:${address.port}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const retryProposalResponse = await fetch(`${base}/api/actions`, {
      method: "POST",
      headers,
      body: JSON.stringify({ type: "task_retry", targetId: failed.id }),
    });
    expect(retryProposalResponse.status).toBe(201);
    const retryProposal = (await retryProposalResponse.json()) as {
      action: { id: string };
      confirmationPhrase: string;
    };
    const retryResponse = await fetch(
      `${base}/api/actions/${retryProposal.action.id}/confirm`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          confirmationPhrase: retryProposal.confirmationPhrase,
        }),
      },
    );
    expect(retryResponse.status).toBe(200);
    const retryAction = (await retryResponse.json()) as {
      resultTaskId?: string;
    };
    expect(retryAction.resultTaskId).toBeDefined();
    expect(await store.get(retryAction.resultTaskId!)).toMatchObject({
      status: "pending",
      metadata: expect.objectContaining({ retryOfTaskId: failed.id }),
    });

    const replayProposalResponse = await fetch(`${base}/api/actions`, {
      method: "POST",
      headers,
      body: JSON.stringify({ type: "task_replay", targetId: succeeded.id }),
    });
    expect(replayProposalResponse.status).toBe(201);
    const replayProposal = (await replayProposalResponse.json()) as {
      action: { id: string };
      confirmationPhrase: string;
    };
    const replayResponse = await fetch(
      `${base}/api/actions/${replayProposal.action.id}/confirm`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          confirmationPhrase: replayProposal.confirmationPhrase,
        }),
      },
    );
    expect(replayResponse.status).toBe(200);
    expect(await store.getExecution(succeeded.id)).toMatchObject({
      output: { result: "durable evidence" },
    });
    expect(
      (await store.list(succeeded.id)).some(
        (event) =>
          event.type === "task.execution_replayed" &&
          event.attributes.agentInvoked === false,
      ),
    ).toBe(true);
  });

  it("stages an evidence-backed routing policy without activating it", async () => {
    const store = new SqliteStore(":memory:");
    for (const provider of ["recommended-cli", "baseline-cli"]) {
      for (let index = 0; index < 5; index += 1) {
        const task = (
          await store.create({
            goal: `${provider} sample ${index}`,
            capability: "planning",
          })
        ).task;
        await store.saveMetrics({
          taskId: task.id,
          agentId: `${provider}-planner`,
          providerId: provider,
          outcome:
            provider === "recommended-cli" || index < 3
              ? "succeeded"
              : "failed",
          latencyMs: provider === "recommended-cli" ? 400 : 800,
          costStatus: "unavailable",
          costReason: "Subscription authentication.",
          recordedAt: `2026-08-04T12:00:0${index}.000Z`,
        });
        if (index < 3) {
          await store.saveQualityEvaluation({
            taskId: task.id,
            evaluatorId: `benchmark-reviewer-${index}`,
            score: provider === "recommended-cli" ? 0.9 : 0.6,
            summary: "Independent benchmark evaluation.",
            recordedAt: `2026-08-04T12:10:0${index}.000Z`,
          });
        }
      }
    }
    const server = new MissionControlServer({ port: 0, token, store });
    active = { server, store };
    const address = await server.start();
    const base = `http://${address.host}:${address.port}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const proposalResponse = await fetch(`${base}/api/actions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: "routing_policy_stage",
        targetId: "planning/recommended-cli/recommended-cli-planner",
      }),
    });
    expect(proposalResponse.status).toBe(201);
    const proposal = (await proposalResponse.json()) as {
      action: { id: string };
      confirmationPhrase: string;
    };
    const confirmation = await fetch(
      `${base}/api/actions/${proposal.action.id}/confirm`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          confirmationPhrase: proposal.confirmationPhrase,
        }),
      },
    );
    expect(confirmation.status).toBe(200);
    expect(
      (await confirmation.json()) as { resultPolicyVersion?: number },
    ).toMatchObject({ resultPolicyVersion: 2 });
    const policies = await fetch(`${base}/api/routing-policies`, { headers });
    expect((await policies.json()) as unknown).toEqual([
      expect.objectContaining({
        version: 2,
        status: "staged",
        capability: "planning",
        agentId: "recommended-cli-planner",
      }),
    ]);
    const activationProposalResponse = await fetch(`${base}/api/actions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: "routing_policy_activate",
        targetId: "2",
      }),
    });
    const activationProposal = (await activationProposalResponse.json()) as {
      action: { id: string };
      confirmationPhrase: string;
    };
    expect(
      await fetch(
        `${base}/api/actions/${activationProposal.action.id}/confirm`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            confirmationPhrase: activationProposal.confirmationPhrase,
          }),
        },
      ),
    ).toHaveProperty("status", 200);
    expect(await store.listRoutingPolicyVersions(10)).toEqual([
      expect.objectContaining({ version: 2, status: "active" }),
    ]);
  });
});
