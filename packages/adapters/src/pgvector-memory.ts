import { createHash, randomUUID } from "node:crypto";
import type {
  MemoryEntry,
  MemoryProvider,
  MemorySearchResult,
  NewMemoryEntry,
} from "@conductor/contracts";
import pg from "pg";
import { HashEmbedding } from "./hash-embedding.js";

interface PgVectorMemoryRow {
  id: string;
  kind: MemoryEntry["kind"];
  content: string;
  content_sha256: string;
  provenance: MemoryEntry["provenance"];
  created_at: Date;
  expires_at: Date | null;
  score?: number;
}

export class PgVectorMemoryStore implements MemoryProvider {
  readonly #client: pg.Client;
  readonly #embedding: HashEmbedding;
  readonly #runId: string;
  readonly #now: () => Date;

  private constructor(
    client: pg.Client,
    embedding: HashEmbedding,
    runId: string,
    now: () => Date,
  ) {
    this.#client = client;
    this.#embedding = embedding;
    this.#runId = runId;
    this.#now = now;
  }

  static async connect(
    connectionString: string,
    options: {
      readonly dimensions?: number;
      readonly runId?: string;
      readonly now?: () => Date;
    } = {},
  ): Promise<PgVectorMemoryStore> {
    const client = new pg.Client({ connectionString });
    await client.connect();
    const embedding = new HashEmbedding(options.dimensions);
    const store = new PgVectorMemoryStore(
      client,
      embedding,
      options.runId ?? randomUUID(),
      options.now ?? (() => new Date()),
    );
    await store.#initialize();
    return store;
  }

  async close(cleanup = true): Promise<void> {
    if (cleanup) {
      await this.#client.query(
        "DELETE FROM conductor_memory_evaluation WHERE run_id = $1",
        [this.#runId],
      );
    }
    await this.#client.end();
  }

  async remember(input: NewMemoryEntry): Promise<MemoryEntry> {
    const content = input.content.trim();
    validateMemory(input, content);
    const id = randomUUID();
    const createdAt = this.#now().toISOString();
    const contentSha256 = createHash("sha256").update(content).digest("hex");
    const entry: MemoryEntry = {
      id,
      kind: input.kind ?? "knowledge",
      content,
      contentSha256,
      provenance: input.provenance,
      createdAt,
      ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
    };
    await this.#client.query(
      `INSERT INTO conductor_memory_evaluation
        (run_id, id, kind, content, content_sha256, provenance, created_at,
         expires_at, embedding)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9::vector)`,
      [
        this.#runId,
        entry.id,
        entry.kind,
        entry.content,
        entry.contentSha256,
        JSON.stringify(entry.provenance),
        entry.createdAt,
        entry.expiresAt ?? null,
        vectorLiteral(this.#embedding.embed(entry.content)),
      ],
    );
    return entry;
  }

  async search(
    query: string,
    limit = 10,
  ): Promise<readonly MemorySearchResult[]> {
    if (query.trim().length === 0) {
      throw new Error("Memory search query is required.");
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error("Memory search limit must be between 1 and 100.");
    }
    const result = await this.#client.query<PgVectorMemoryRow>(
      `SELECT id, kind, content, content_sha256, provenance, created_at,
              expires_at, 1 - (embedding <=> $1::vector) AS score
       FROM conductor_memory_evaluation
       WHERE run_id = $2
         AND (expires_at IS NULL OR expires_at > $3)
       ORDER BY embedding <=> $1::vector, created_at DESC
       LIMIT $4`,
      [
        vectorLiteral(this.#embedding.embed(query)),
        this.#runId,
        this.#now().toISOString(),
        limit,
      ],
    );
    return result.rows.map((row) => ({
      entry: toEntry(row),
      score: Number(row.score ?? 0),
    }));
  }

  async #initialize(): Promise<void> {
    await this.#client.query("CREATE EXTENSION IF NOT EXISTS vector");
    await this.#client.query(`
      CREATE TABLE IF NOT EXISTS conductor_memory_evaluation (
        run_id TEXT NOT NULL,
        id UUID NOT NULL,
        kind TEXT NOT NULL,
        content TEXT NOT NULL,
        content_sha256 TEXT NOT NULL,
        provenance JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ,
        embedding vector(${this.#embedding.dimensions}) NOT NULL,
        PRIMARY KEY (run_id, id)
      )
    `);
  }
}

function validateMemory(input: NewMemoryEntry, content: string): void {
  if (content.length === 0) throw new Error("Memory content is required.");
  if (input.provenance.source.trim().length === 0) {
    throw new Error("Memory provenance source is required.");
  }
  if (!Number.isFinite(Date.parse(input.provenance.capturedAt))) {
    throw new Error("Memory provenance capturedAt must be an ISO timestamp.");
  }
  if (
    input.expiresAt !== undefined &&
    !Number.isFinite(Date.parse(input.expiresAt))
  ) {
    throw new Error("Memory expiresAt must be an ISO timestamp.");
  }
}

function vectorLiteral(vector: readonly number[]): string {
  return `[${vector.join(",")}]`;
}

function toEntry(row: PgVectorMemoryRow): MemoryEntry {
  return {
    id: row.id,
    kind: row.kind,
    content: row.content,
    contentSha256: row.content_sha256,
    provenance: row.provenance,
    createdAt: row.created_at.toISOString(),
    ...(row.expires_at === null
      ? {}
      : { expiresAt: row.expires_at.toISOString() }),
  };
}
