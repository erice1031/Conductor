import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteMemoryStore } from "../src/sqlite-memory.js";

describe("SqliteMemoryStore", () => {
  it("persists provenance and retrieves ranked matching knowledge", async () => {
    const path = join(
      mkdtempSync(join(tmpdir(), "conductor-memory-")),
      "memory.sqlite",
    );
    const store = new SqliteMemoryStore(path);
    const entry = await store.remember({
      content: "Use PostgreSQL for transactional production state.",
      provenance: {
        source: "architecture-decision",
        sourceUri: "docs/architecture.md",
        capturedAt: "2026-08-04T00:00:00.000Z",
        taskId: "task-1",
      },
    });
    expect(entry.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    store.close();

    const reopened = new SqliteMemoryStore(path);
    const results = await reopened.search("PostgreSQL production", 10);
    expect(results).toHaveLength(1);
    expect(results[0]?.score).toBe(1);
    expect(results[0]?.entry.id).toBe(entry.id);
    expect(results[0]?.entry.provenance.sourceUri).toBe("docs/architecture.md");
    await expect(reopened.search(" ", 10)).rejects.toThrow(
      "Memory search query is required",
    );
    await expect(reopened.search("state", 101)).rejects.toThrow(
      "Memory search limit must be between 1 and 100",
    );
    reopened.close();
  });

  it("rejects knowledge without valid provenance", async () => {
    const store = new SqliteMemoryStore(
      join(mkdtempSync(join(tmpdir(), "conductor-memory-")), "memory.sqlite"),
    );
    await expect(
      store.remember({
        content: "Unattributed",
        provenance: { source: "", capturedAt: "invalid" },
      }),
    ).rejects.toThrow("Memory provenance source is required");
    store.close();
  });

  it("governs redaction, deletion, retention, and conflict candidates", async () => {
    const store = new SqliteMemoryStore(
      ":memory:",
      () => new Date("2026-08-04"),
    );
    const first = await store.remember({
      content: "Use SQLite for the production memory backend.",
      provenance: {
        source: "operator",
        sourceUri: "conductor://decisions/memory-backend",
        capturedAt: "2026-08-01T00:00:00.000Z",
      },
    });
    const second = await store.remember({
      content:
        "Use PostgreSQL with pgvector for the production memory backend.",
      provenance: {
        source: "operator",
        sourceUri: "conductor://decisions/memory-backend",
        capturedAt: "2026-08-04T00:00:00.000Z",
      },
    });
    const expiring = await store.remember({
      content: "Temporary incident context.",
      provenance: {
        source: "incident",
        sourceUri: "conductor://incidents/1",
        capturedAt: "2026-08-01T00:00:00.000Z",
      },
      expiresAt: "2026-08-03T00:00:00.000Z",
    });

    const conflicts = await store.findContradictions();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.sourceUri).toBe(
      "conductor://decisions/memory-backend",
    );

    const redaction = await store.redact(first.id, "Superseded decision");
    expect(redaction.action).toBe("redacted");
    expect(
      (await store.search("SQLite production")).map(
        (result) => result.entry.id,
      ),
    ).not.toContain(first.id);
    await expect(store.redact(first.id, "Again")).rejects.toThrow(
      "already redacted",
    );

    const deletion = await store.delete(second.id, "Withdrawn by operator");
    expect(deletion.action).toBe("deleted");
    expect(await store.search("PostgreSQL pgvector")).toHaveLength(0);
    await expect(store.delete(second.id, "Again")).rejects.toThrow("not found");

    const pruned = await store.pruneExpired("2026-08-04T00:00:00.000Z");
    expect(pruned.map((receipt) => receipt.entryId)).toEqual([expiring.id]);
    expect(await store.search("incident context")).toHaveLength(0);
    await expect(store.pruneExpired("invalid")).rejects.toThrow(
      "must be an ISO timestamp",
    );
    store.close();
  });
});
