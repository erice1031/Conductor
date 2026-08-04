# GBrain versus PostgreSQL/pgvector

## Decision summary

Use PostgreSQL with pgvector as the preferred **baseline to implement and
measure first**. Keep GBrain as a candidate optional adapter for enriched,
agent-facing knowledge work. This is an architecture recommendation, not a
performance verdict: neither backend has yet run Conductor's benchmark.

Transactional tasks, approvals, audits, and execution state remain outside both
shared-memory implementations.

## Why these are not equivalent products

GBrain is a complete brain service. Its documented surface includes hybrid
retrieval, reciprocal-rank fusion, reranking, synthesis with citations and gap
analysis, typed knowledge-graph edges, ingestion workflows, MCP tools, and both
PGlite and PostgreSQL deployment paths. It therefore offers more product
capability, but also owns more policy and operational surface.

pgvector is an open-source PostgreSQL extension. It supports exact nearest
neighbor search by default and optional HNSW and IVFFlat approximate indexes. It
composes with PostgreSQL full-text search for hybrid retrieval and keeps vectors
beside relational data. Application code must supply ingestion, chunking,
embeddings, ranking, citations, governance, and agent tools.

## Preliminary scorecard

| Dimension         | GBrain                                                          | PostgreSQL/pgvector baseline                                                  |
| ----------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Abstraction       | Complete knowledge/brain product                                | Vector primitive in a relational database                                     |
| Retrieval         | Documented hybrid pipeline, graph traversal, and reranking      | Exact or ANN vector search; hybrid search composed by the application         |
| Answer synthesis  | Built in, with citations and gap analysis                       | Must be implemented by Conductor                                              |
| Knowledge graph   | Built in                                                        | Must be modeled separately                                                    |
| Local start       | PGlite path documented                                          | Requires PostgreSQL plus the extension                                        |
| Governance fit    | Must map GBrain scopes and operations to Conductor policy       | Native relational constraints and transactions; application still owns policy |
| Portability       | Adapter isolates the product-specific API                       | Standard Postgres access plus a pgvector-specific column/index                |
| Operational scope | Larger, because it includes ingestion, jobs, MCP, and synthesis | Smaller, but Conductor must build missing layers                              |

## Evaluation protocol

Run each adapter through `evaluateMemoryProvider` using the same versioned
fixtures:

1. Start with an empty isolated database.
2. Use the same source text, provenance, captured timestamps, and relevance
   judgments.
3. Pin embedding model, dimensions, chunking, and backend versions.
4. Warm up once, then record at least 30 measured runs.
5. Report precision@k, recall@k, mean reciprocal rank, provenance completeness,
   ingestion latency, and query latency.
6. Add governance cases before adoption: redact a secret, delete a source,
   expire retained content, identify conflicting decisions, and prove removed
   content cannot be retrieved.
7. Test at small, medium, and projected production corpus sizes.

Run the current harness with:

```sh
npm run memory:eval
```

The current executable result covers only Conductor's SQLite lexical store and
serves as a harness smoke test.

## Adoption gate

Do not select a production memory backend until both live adapters:

- pass the same retrieval fixtures;
- preserve mandatory provenance;
- demonstrate redaction and deletion semantics;
- expose enough health and latency data for operations;
- keep credentials outside repository configuration; and
- leave task and approval state independent.

## Primary sources

- [GBrain repository and product overview](https://github.com/garrytan/gbrain)
- [GBrain: brain versus memory](https://github.com/garrytan/gbrain/blob/master/docs/guides/brain-vs-memory.md)
- [GBrain repository architecture](https://github.com/garrytan/gbrain/blob/master/docs/guides/repo-architecture.md)
- [pgvector repository and index documentation](https://github.com/pgvector/pgvector)
- [pgvector Node and TypeScript support](https://github.com/pgvector/pgvector-node)
