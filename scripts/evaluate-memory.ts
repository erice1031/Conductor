import { evaluateMemoryProvider, SqliteMemoryStore } from "@conductor/adapters";
import { conductorDecisionScenario } from "./memory-evaluation-scenario.js";

const store = new SqliteMemoryStore(":memory:");
try {
  const result = await evaluateMemoryProvider(
    "sqlite-lexical",
    store,
    conductorDecisionScenario,
  );
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} finally {
  store.close();
}
