import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FileArtifactStore } from "../src/file-artifacts.js";
import { RegisteredArtifactStore } from "../src/registered-artifacts.js";

describe("FileArtifactStore", () => {
  it("writes private JSON artifacts with reproducible integrity metadata", async () => {
    const root = mkdtempSync(join(tmpdir(), "conductor-artifacts-"));
    const store = new FileArtifactStore(root);

    const record = await store.putJson("task-1.review-evidence", {
      schemaVersion: 1,
      decision: "awaiting_operator",
    });

    expect(record.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(record.sizeBytes).toBeGreaterThan(0);
    expect(JSON.parse(readFileSync(record.uri, "utf8"))).toEqual({
      schemaVersion: 1,
      decision: "awaiting_operator",
    });
    expect(await store.get(record.id)).toMatchObject({
      id: record.id,
      sha256: record.sha256,
      sizeBytes: record.sizeBytes,
    });
  });

  it("rejects artifact identifiers that could escape the root", async () => {
    const store = new FileArtifactStore(
      mkdtempSync(join(tmpdir(), "conductor-artifacts-")),
    );

    await expect(store.putJson("../escape", {})).rejects.toThrow(
      "Unsafe artifact identifier",
    );
  });

  it("registers written artifacts with their owner task", async () => {
    const root = mkdtempSync(join(tmpdir(), "conductor-artifact-registry-"));
    const registrations: unknown[] = [];
    const store = new RegisteredArtifactStore(new FileArtifactStore(root), {
      registerArtifact: async (artifact, ownerTaskId) => {
        registrations.push({ artifact, ownerTaskId });
      },
      listArtifacts: async () => [],
    });

    const artifact = await store.putJson(
      "task-1.evidence",
      { safe: true },
      "task-1",
    );

    expect(registrations).toEqual([{ artifact, ownerTaskId: "task-1" }]);
  });
});
