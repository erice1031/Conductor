import { performance } from "node:perf_hooks";
import type {
  MemoryProvider,
  MemoryProvenance,
  NewMemoryEntry,
} from "@conductor/contracts";

export interface MemoryEvaluationDocument {
  readonly label: string;
  readonly content: string;
  readonly provenance: MemoryProvenance;
}

export interface MemoryEvaluationQuery {
  readonly query: string;
  readonly relevantLabels: readonly string[];
}

export interface MemoryEvaluationScenario {
  readonly name: string;
  readonly documents: readonly MemoryEvaluationDocument[];
  readonly queries: readonly MemoryEvaluationQuery[];
  readonly limit: number;
}

export interface MemoryEvaluationResult {
  readonly providerId: string;
  readonly scenario: string;
  readonly documentCount: number;
  readonly queryCount: number;
  readonly limit: number;
  readonly precisionAtK: number;
  readonly recallAtK: number;
  readonly meanReciprocalRank: number;
  readonly provenanceCompleteness: number;
  readonly ingestionLatencyMs: number;
  readonly queryLatencyMs: number;
}

export async function evaluateMemoryProvider(
  providerId: string,
  provider: MemoryProvider,
  scenario: MemoryEvaluationScenario,
): Promise<MemoryEvaluationResult> {
  validateScenario(scenario);
  const labelsBySourceUri = new Map(
    scenario.documents.map((document) => [
      document.provenance.sourceUri,
      document.label,
    ]),
  );

  const ingestionStartedAt = performance.now();
  for (const document of scenario.documents) {
    await provider.remember(toNewEntry(document));
  }
  const ingestionLatencyMs = performance.now() - ingestionStartedAt;

  let precision = 0;
  let recall = 0;
  let reciprocalRank = 0;
  let completeProvenance = 0;
  let returnedResults = 0;
  const queryStartedAt = performance.now();

  for (const evaluationQuery of scenario.queries) {
    const results = await provider.search(
      evaluationQuery.query,
      scenario.limit,
    );
    const returnedLabels = results
      .map((result) => labelsBySourceUri.get(result.entry.provenance.sourceUri))
      .filter((label): label is string => label !== undefined);
    const relevant = new Set(evaluationQuery.relevantLabels);
    const relevantReturned = returnedLabels.filter((label) =>
      relevant.has(label),
    );

    precision += relevantReturned.length / Math.max(results.length, 1);
    recall += relevantReturned.length / relevant.size;
    const firstRelevantIndex = returnedLabels.findIndex((label) =>
      relevant.has(label),
    );
    if (firstRelevantIndex >= 0) reciprocalRank += 1 / (firstRelevantIndex + 1);

    for (const result of results) {
      returnedResults += 1;
      if (
        result.entry.provenance.source.trim().length > 0 &&
        Number.isFinite(Date.parse(result.entry.provenance.capturedAt))
      ) {
        completeProvenance += 1;
      }
    }
  }
  const queryLatencyMs = performance.now() - queryStartedAt;
  const queryCount = scenario.queries.length;

  return {
    providerId,
    scenario: scenario.name,
    documentCount: scenario.documents.length,
    queryCount,
    limit: scenario.limit,
    precisionAtK: precision / queryCount,
    recallAtK: recall / queryCount,
    meanReciprocalRank: reciprocalRank / queryCount,
    provenanceCompleteness:
      returnedResults === 0 ? 1 : completeProvenance / returnedResults,
    ingestionLatencyMs,
    queryLatencyMs,
  };
}

function toNewEntry(document: MemoryEvaluationDocument): NewMemoryEntry {
  return {
    content: document.content,
    provenance: document.provenance,
  };
}

function validateScenario(scenario: MemoryEvaluationScenario): void {
  if (scenario.documents.length === 0) {
    throw new Error("A memory evaluation requires at least one document.");
  }
  if (scenario.queries.length === 0) {
    throw new Error("A memory evaluation requires at least one query.");
  }
  if (!Number.isInteger(scenario.limit) || scenario.limit < 1) {
    throw new Error("Memory evaluation limit must be a positive integer.");
  }

  const labels = new Set(scenario.documents.map((document) => document.label));
  if (labels.size !== scenario.documents.length) {
    throw new Error("Memory evaluation document labels must be unique.");
  }
  const sourceUris = scenario.documents.map(
    (document) => document.provenance.sourceUri,
  );
  if (
    sourceUris.some((sourceUri) => sourceUri === undefined) ||
    new Set(sourceUris).size !== sourceUris.length
  ) {
    throw new Error(
      "Memory evaluation documents require unique provenance sourceUri values.",
    );
  }
  for (const query of scenario.queries) {
    if (query.relevantLabels.length === 0) {
      throw new Error("Every evaluation query requires a relevant document.");
    }
    if (query.relevantLabels.some((label) => !labels.has(label))) {
      throw new Error("Evaluation query references an unknown document label.");
    }
  }
}
