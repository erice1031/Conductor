import { describe, expect, it } from "vitest";
import {
  evaluateMemoryProvider,
  type MemoryEvaluationScenario,
} from "../src/memory-evaluation.js";
import { SqliteMemoryStore } from "../src/sqlite-memory.js";

const scenario: MemoryEvaluationScenario = {
  name: "project-decisions-v1",
  limit: 2,
  documents: [
    {
      label: "subscription-auth",
      content:
        "Conductor uses subscription-authenticated Codex CLI for coding work.",
      provenance: {
        source: "architecture decision",
        sourceUri: "conductor://decisions/subscription-auth",
        capturedAt: "2026-08-01T12:00:00.000Z",
      },
    },
    {
      label: "approval-policy",
      content:
        "Publishing and destructive actions require explicit human approval.",
      provenance: {
        source: "security policy",
        sourceUri: "conductor://decisions/approval-policy",
        capturedAt: "2026-08-02T12:00:00.000Z",
      },
    },
    {
      label: "memory-boundary",
      content:
        "Shared memory remains independent from transactional task state.",
      provenance: {
        source: "architecture decision",
        sourceUri: "conductor://decisions/memory-boundary",
        capturedAt: "2026-08-03T12:00:00.000Z",
      },
    },
  ],
  queries: [
    {
      query: "subscription authenticated coding",
      relevantLabels: ["subscription-auth"],
    },
    {
      query: "human approval destructive publishing",
      relevantLabels: ["approval-policy"],
    },
    {
      query: "memory independent transactional task",
      relevantLabels: ["memory-boundary"],
    },
  ],
};

describe("evaluateMemoryProvider", () => {
  it("measures retrieval quality, provenance, and latency", async () => {
    const store = new SqliteMemoryStore(":memory:");

    try {
      const result = await evaluateMemoryProvider(
        "sqlite-lexical",
        store,
        scenario,
      );

      expect(result.precisionAtK).toBe(1);
      expect(result.recallAtK).toBe(1);
      expect(result.meanReciprocalRank).toBe(1);
      expect(result.provenanceCompleteness).toBe(1);
      expect(result.ingestionLatencyMs).toBeGreaterThanOrEqual(0);
      expect(result.queryLatencyMs).toBeGreaterThanOrEqual(0);
    } finally {
      store.close();
    }
  });

  it("rejects fixtures without stable provenance identifiers", async () => {
    const store = new SqliteMemoryStore(":memory:");

    await expect(
      evaluateMemoryProvider("sqlite-lexical", store, {
        ...scenario,
        documents: [
          {
            ...scenario.documents[0],
            provenance: {
              ...scenario.documents[0].provenance,
              sourceUri: undefined,
            },
          },
        ],
        queries: [
          {
            query: "subscription",
            relevantLabels: ["subscription-auth"],
          },
        ],
      }),
    ).rejects.toThrow("unique provenance sourceUri");
    store.close();
  });
});
