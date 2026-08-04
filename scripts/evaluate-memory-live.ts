import {
  evaluateMemoryProvider,
  GBrainKeywordMemoryStore,
  PgVectorMemoryStore,
} from "@conductor/adapters";
import { conductorDecisionScenario } from "./memory-evaluation-scenario.js";

const connectionString =
  process.env.CONDUCTOR_PGVECTOR_URL ??
  "postgresql://localhost:5432/conductor_memory_eval";
const pgvector = await PgVectorMemoryStore.connect(connectionString);

try {
  const pgvectorResult = await evaluateMemoryProvider(
    "pgvector-hash-embedding",
    pgvector,
    conductorDecisionScenario,
  );
  const gbrainResult = await evaluateMemoryProvider(
    "gbrain-keyword",
    new GBrainKeywordMemoryStore(),
    conductorDecisionScenario,
  );
  process.stdout.write(
    `${JSON.stringify(
      {
        schemaVersion: 1,
        limitations: [
          "The pgvector run uses deterministic local feature hashing, not a production embedding model.",
          "The GBrain run uses credential-free keyword search, not hybrid vector retrieval, reranking, synthesis, or graph traversal.",
          "Latency totals include local process startup for each GBrain CLI operation.",
        ],
        results: [pgvectorResult, gbrainResult],
      },
      null,
      2,
    )}\n`,
  );
} finally {
  await pgvector.close();
}
