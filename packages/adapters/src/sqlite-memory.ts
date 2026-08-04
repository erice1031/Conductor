import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  MemoryContradictionCandidate,
  MemoryEntry,
  MemoryLifecycleProvider,
  MemoryMutationReceipt,
  MemorySearchResult,
  NewMemoryEntry,
} from "@conductor/contracts";

interface MemoryRow {
  id: string;
  kind: "knowledge" | "decision";
  content: string;
  content_sha256: string;
  provenance: string;
  created_at: string;
  expires_at: string | null;
  redacted_at: string | null;
}

export class SqliteMemoryStore implements MemoryLifecycleProvider {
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
    this.#addColumn("expires_at", "TEXT");
    this.#addColumn("redacted_at", "TEXT");
    this.#addColumn("kind", "TEXT NOT NULL DEFAULT 'knowledge'");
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
    if (
      input.expiresAt !== undefined &&
      !Number.isFinite(Date.parse(input.expiresAt))
    ) {
      throw new Error("Memory expiresAt must be an ISO timestamp.");
    }
    const entry: MemoryEntry = {
      id: randomUUID(),
      kind: input.kind ?? "knowledge",
      content,
      contentSha256: createHash("sha256").update(content).digest("hex"),
      provenance: input.provenance,
      createdAt: this.#now().toISOString(),
      ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
    };
    this.#database
      .prepare(
        `INSERT INTO memories
          (id, kind, content, content_sha256, provenance, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.kind,
        entry.content,
        entry.contentSha256,
        JSON.stringify(entry.provenance),
        entry.createdAt,
        entry.expiresAt ?? null,
      );
    return entry;
  }

  async search(
    query: string,
    limit = 10,
  ): Promise<readonly MemorySearchResult[]> {
    return this.#search(query, limit);
  }

  async searchDecisions(
    query: string,
    limit = 5,
  ): Promise<readonly MemorySearchResult[]> {
    return this.#search(query, limit, "decision");
  }

  #search(
    query: string,
    limit: number,
    kind?: MemoryEntry["kind"],
  ): readonly MemorySearchResult[] {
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
      .prepare(
        `SELECT * FROM memories
         WHERE redacted_at IS NULL
           AND (expires_at IS NULL OR expires_at > ?)
           AND (? IS NULL OR kind = ?)
         ORDER BY created_at DESC`,
      )
      .all(
        this.#now().toISOString(),
        kind ?? null,
        kind ?? null,
      ) as unknown as MemoryRow[];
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

  async redact(id: string, reason: string): Promise<MemoryMutationReceipt> {
    requireReason(reason);
    const row = this.#requireActive(id);
    const occurredAt = this.#now().toISOString();
    this.#database
      .prepare(
        `UPDATE memories
         SET content = ?, redacted_at = ?
         WHERE id = ? AND redacted_at IS NULL`,
      )
      .run(`[REDACTED:${row.content_sha256.slice(0, 12)}]`, occurredAt, id);
    return mutationReceipt(row, "redacted", reason, occurredAt);
  }

  async delete(id: string, reason: string): Promise<MemoryMutationReceipt> {
    requireReason(reason);
    const row = this.#requireRow(id);
    const occurredAt = this.#now().toISOString();
    this.#database.prepare("DELETE FROM memories WHERE id = ?").run(id);
    return mutationReceipt(row, "deleted", reason, occurredAt);
  }

  async pruneExpired(
    asOf = this.#now().toISOString(),
  ): Promise<readonly MemoryMutationReceipt[]> {
    requireTimestamp(asOf, "Memory prune asOf");
    const rows = this.#database
      .prepare(
        `SELECT * FROM memories
         WHERE expires_at IS NOT NULL AND expires_at <= ?`,
      )
      .all(asOf) as unknown as MemoryRow[];
    const occurredAt = this.#now().toISOString();
    const remove = this.#database.prepare("DELETE FROM memories WHERE id = ?");
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      for (const row of rows) remove.run(row.id);
      this.#database.exec("COMMIT");
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
    return rows.map((row) =>
      mutationReceipt(
        row,
        "deleted",
        `retention expired at ${String(row.expires_at)}`,
        occurredAt,
      ),
    );
  }

  async findContradictions(): Promise<readonly MemoryContradictionCandidate[]> {
    const rows = this.#database
      .prepare(
        `SELECT * FROM memories
         WHERE redacted_at IS NULL
           AND (expires_at IS NULL OR expires_at > ?)
           AND json_extract(provenance, '$.sourceUri') IS NOT NULL
         ORDER BY created_at DESC`,
      )
      .all(this.#now().toISOString()) as unknown as MemoryRow[];
    const bySourceUri = new Map<string, MemoryEntry[]>();
    for (const row of rows) {
      const entry = toEntry(row);
      const sourceUri = entry.provenance.sourceUri;
      if (sourceUri === undefined) continue;
      const entries = bySourceUri.get(sourceUri) ?? [];
      entries.push(entry);
      bySourceUri.set(sourceUri, entries);
    }
    return [...bySourceUri]
      .filter(
        ([, entries]) =>
          entries.length > 1 &&
          new Set(entries.map((entry) => entry.contentSha256)).size > 1,
      )
      .map(([sourceUri, entries]) => ({ sourceUri, entries }));
  }

  #addColumn(name: string, declaration: string): void {
    const columns = this.#database
      .prepare("PRAGMA table_info(memories)")
      .all() as unknown as { name: string }[];
    if (!columns.some((column) => column.name === name)) {
      this.#database.exec(
        `ALTER TABLE memories ADD COLUMN ${name} ${declaration}`,
      );
    }
  }

  #requireRow(id: string): MemoryRow {
    const row = this.#database
      .prepare("SELECT * FROM memories WHERE id = ?")
      .get(id) as unknown as MemoryRow | undefined;
    if (row === undefined) throw new Error(`Memory entry not found: ${id}`);
    return row;
  }

  #requireActive(id: string): MemoryRow {
    const row = this.#requireRow(id);
    if (row.redacted_at !== null) {
      throw new Error(`Memory entry is already redacted: ${id}`);
    }
    return row;
  }
}

function toEntry(row: MemoryRow): MemoryEntry {
  return {
    id: row.id,
    kind: row.kind,
    content: row.content,
    contentSha256: row.content_sha256,
    provenance: JSON.parse(row.provenance) as MemoryEntry["provenance"],
    createdAt: row.created_at,
    ...(row.expires_at === null ? {} : { expiresAt: row.expires_at }),
  };
}

function mutationReceipt(
  row: MemoryRow,
  action: MemoryMutationReceipt["action"],
  reason: string,
  occurredAt: string,
): MemoryMutationReceipt {
  return {
    entryId: row.id,
    action,
    priorContentSha256: row.content_sha256,
    reason: reason.trim(),
    occurredAt,
  };
}

function requireReason(reason: string): void {
  if (reason.trim().length === 0) {
    throw new Error("Memory lifecycle reason is required.");
  }
}

function requireTimestamp(value: string, label: string): void {
  if (!Number.isFinite(Date.parse(value))) {
    throw new Error(`${label} must be an ISO timestamp.`);
  }
}
