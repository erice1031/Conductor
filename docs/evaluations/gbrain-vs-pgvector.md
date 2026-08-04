# GBrain versus PostgreSQL/pgvector

## Decision summary

Use PostgreSQL with pgvector as the preferred **baseline to implement and
measure first**. Keep GBrain as a candidate optional adapter for enriched,
agent-facing knowledge work. Both live integrations now run, but the first
credential-free results are an adapter validation—not a production performance
verdict.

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

The SQLite command remains the fast harness smoke test. Run the live,
credential-free integrations with:

```sh
npm run memory:eval:live
```

## First live integration result

Environment on 2026-08-04:

- PostgreSQL 17.10 with pgvector 0.8.6;
- GBrain 0.42.72.1 backed by the isolated PostgreSQL database;
- four documents and four queries, with `k = 3`; and
- one measured run, without warm-up.

| Provider mode            | Precision@3 | Recall@3 |  MRR | Provenance | Ingest total | Query total |
| ------------------------ | ----------: | -------: | ---: | ---------: | -----------: | ----------: |
| pgvector feature hashing |       0.333 |    1.000 | 1.00 |      1.000 |       3.0 ms |      3.5 ms |
| GBrain keyword CLI       |       0.875 |    1.000 | 1.00 |      1.000 |    2391.5 ms |   1970.2 ms |

The pgvector mode uses deterministic 128-dimensional feature hashing, not a
production embedding model. GBrain uses full-text search, not its hybrid vector,
reranking, synthesis, or graph capabilities. GBrain latency also includes a new
CLI process for every operation. These numbers confirm working integrations and
correct ranking on the tiny fixture; they do not support choosing a semantic
retrieval winner.

## Adoption gate

Do not select a production memory backend until both live adapters:

- pass the same retrieval fixtures;
- preserve mandatory provenance;
- demonstrate redaction and deletion semantics;
- expose enough health and latency data for operations;
- keep credentials outside repository configuration; and
- leave task and approval state independent.

The live integration gate is satisfied. The production semantic-search gate
remains open.

## Primary sources

- [GBrain repository and product overview](https://github.com/garrytan/gbrain)
- [GBrain: brain versus memory](https://github.com/garrytan/gbrain/blob/master/docs/guides/brain-vs-memory.md)
- [GBrain repository architecture](https://github.com/garrytan/gbrain/blob/master/docs/guides/repo-architecture.md)
- [pgvector repository and index documentation](https://github.com/pgvector/pgvector)
- [pgvector Node and TypeScript support](https://github.com/pgvector/pgvector-node)
