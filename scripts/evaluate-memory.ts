import {
  evaluateMemoryProvider,
  SqliteMemoryStore,
  type MemoryEvaluationScenario,
} from "@conductor/adapters";

const capturedAt = "2026-08-04T00:00:00.000Z";
const scenario: MemoryEvaluationScenario = {
  name: "conductor-project-decisions-v1",
  limit: 3,
  documents: [
    {
      label: "provider-auth",
      content:
        "Conductor uses subscription-authenticated Codex CLI as its first coding provider.",
      provenance: {
        source: "ADR 0003",
        sourceUri: "docs/decisions/0003-codex-cli-first-provider.md",
        capturedAt,
      },
    },
    {
      label: "approval-boundary",
      content:
        "Destructive actions, publishing, deployment, and shared Git changes require explicit human approval.",
      provenance: {
        source: "security policy",
        sourceUri: "SECURITY.md",
        capturedAt,
      },
    },
    {
      label: "memory-boundary",
      content:
        "Shared semantic memory is separate from transactional task state and every memory requires provenance.",
      provenance: {
        source: "ADR 0017",
        sourceUri: "docs/decisions/0017-provenance-first-memory.md",
        capturedAt,
      },
    },
    {
      label: "workspace-boundary",
      content:
        "Builder agents work in isolated detached Git workspaces before an approved branch is created.",
      provenance: {
        source: "ADR 0006",
        sourceUri: "docs/decisions/0006-git-grounded-workspace-lifecycle.md",
        capturedAt,
      },
    },
  ],
  queries: [
    {
      query: "subscription authenticated coding provider",
      relevantLabels: ["provider-auth"],
    },
    {
      query: "approval destructive publishing deployment",
      relevantLabels: ["approval-boundary"],
    },
    {
      query: "semantic memory transactional state provenance",
      relevantLabels: ["memory-boundary"],
    },
    {
      query: "builder isolated git workspace",
      relevantLabels: ["workspace-boundary"],
    },
  ],
};

const store = new SqliteMemoryStore(":memory:");
try {
  const result = await evaluateMemoryProvider(
    "sqlite-lexical",
    store,
    scenario,
  );
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} finally {
  store.close();
}
