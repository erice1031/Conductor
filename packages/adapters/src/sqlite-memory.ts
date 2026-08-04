import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  MemoryEntry,
  MemoryProvider,
  MemorySearchResult,
  NewMemoryEntry,
} from "@conductor/contracts";

interface MemoryRow {
  id: string;
  content: string;
  content_sha256: string;
  provenance: string;
  created_at: string;
}

export class SqliteMemoryStore implements MemoryProvider {
  readonly #database: DatabaseSync;
  readonly #now: () => Date;

  constructor(path: string, now: () => Date = () => new Date()) {
    mkdirSync(dirname(path), { recursive: true });
    this.#database = new DatabaseSync(path);
    this.#now = now;
    this.#database.exec("PRAGMA journal_mode = WAL;");
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        content_sha256 TEXT NOT NULL,
        provenance TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS memories_created_at
        ON memories(created_at DESC);
    `);
  }

  close(): void {
    this.#database.close();
  }

  async remember(input: NewMemoryEntry): Promise<MemoryEntry> {
    const content = input.content.trim();
    if (content.length === 0) throw new Error("Memory content is required.");
    if (input.provenance.source.trim().length === 0) {
      throw new Error("Memory provenance source is required.");
    }
    if (!Number.isFinite(Date.parse(input.provenance.capturedAt))) {
      throw new Error("Memory provenance capturedAt must be an ISO timestamp.");
    }
    const entry: MemoryEntry = {
      id: randomUUID(),
      content,
      contentSha256: createHash("sha256").update(content).digest("hex"),
      provenance: input.provenance,
      createdAt: this.#now().toISOString(),
    };
    this.#database
      .prepare(
        `INSERT INTO memories
          (id, content, content_sha256, provenance, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.content,
        entry.contentSha256,
        JSON.stringify(entry.provenance),
        entry.createdAt,
      );
    return entry;
  }

  async search(
    query: string,
    limit = 10,
  ): Promise<readonly MemorySearchResult[]> {
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .map((term) => term.trim())
      .filter((term) => term.length > 0);
    if (terms.length === 0) throw new Error("Memory search query is required.");
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error("Memory search limit must be between 1 and 100.");
    }
    const rows = this.#database
      .prepare("SELECT * FROM memories ORDER BY created_at DESC")
      .all() as unknown as MemoryRow[];
    return rows
      .map((row) => {
        const entry = toEntry(row);
        const normalized = entry.content.toLowerCase();
        const matches = terms.filter((term) =>
          normalized.includes(term),
        ).length;
        return { entry, score: matches / terms.length };
      })
      .filter((result) => result.score > 0)
      .sort(
        (left, right) =>
          right.score - left.score ||
          right.entry.createdAt.localeCompare(left.entry.createdAt),
      )
      .slice(0, limit);
  }
}

function toEntry(row: MemoryRow): MemoryEntry {
  return {
    id: row.id,
    content: row.content,
    contentSha256: row.content_sha256,
    provenance: JSON.parse(row.provenance) as MemoryEntry["provenance"],
    createdAt: row.created_at,
  };
}
