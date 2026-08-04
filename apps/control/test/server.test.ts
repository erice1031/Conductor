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
});
