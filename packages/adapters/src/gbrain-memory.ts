import { spawn } from "node:child_process";
import type {
  MemoryEntry,
  MemoryProvider,
  MemorySearchResult,
  NewMemoryEntry,
} from "@conductor/contracts";

interface CaptureReceipt {
  readonly slug: string;
  readonly content_hash: string;
  readonly captured_at: string;
}

export class GBrainKeywordMemoryStore implements MemoryProvider {
  readonly #command: string;
  readonly #prefix: string;
  readonly #entries = new Map<string, MemoryEntry>();
  #counter = 0;

  constructor(
    options: { readonly command?: string; readonly prefix?: string } = {},
  ) {
    this.#command = options.command ?? "gbrain";
    this.#prefix =
      options.prefix ?? `eval/conductor-${process.pid.toString(36)}`;
  }

  async remember(input: NewMemoryEntry): Promise<MemoryEntry> {
    const content = input.content.trim();
    if (content.length === 0) throw new Error("Memory content is required.");
    if (input.provenance.source.trim().length === 0) {
      throw new Error("Memory provenance source is required.");
    }
    const slug = `${this.#prefix}/${String(this.#counter++).padStart(4, "0")}`;
    const output = await run(this.#command, [
      "capture",
      content,
      "--slug",
      slug,
      "--type",
      "note",
      "--json",
    ]);
    const receipt = JSON.parse(output) as CaptureReceipt;
    const entry: MemoryEntry = {
      id: receipt.slug,
      kind: input.kind ?? "knowledge",
      content,
      contentSha256: receipt.content_hash,
      provenance: input.provenance,
      createdAt: receipt.captured_at,
      ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
    };
    this.#entries.set(receipt.slug, entry);
    return entry;
  }

  async search(
    query: string,
    limit = 10,
  ): Promise<readonly MemorySearchResult[]> {
    if (query.trim().length === 0) {
      throw new Error("Memory search query is required.");
    }
    const output = await run(this.#command, [
      "search",
      query,
      "--limit",
      String(limit),
    ]);
    const results: MemorySearchResult[] = [];
    for (const match of parseGBrainSearch(output)) {
      const direct = this.#entries.get(match.slug);
      const entry = direct ?? (await this.#resolveDuplicateContent(match.slug));
      if (entry !== undefined) {
        results.push({ entry, score: match.score });
      }
    }
    return results;
  }

  async #resolveDuplicateContent(
    slug: string,
  ): Promise<MemoryEntry | undefined> {
    const page = await run(this.#command, ["get", slug]);
    return [...this.#entries.values()].find((entry) =>
      page.includes(`\n${entry.content}\n`),
    );
  }
}

export function parseGBrainSearch(
  output: string,
): readonly { readonly slug: string; readonly score: number }[] {
  const matches: { slug: string; score: number }[] = [];
  const pattern = /^\[([\d.]+)\]\s+(\S+)\s+--/gm;
  for (const match of output.matchAll(pattern)) {
    matches.push({ slug: match[2]!, score: Number(match[1]) });
  }
  return matches;
}

async function run(
  command: string,
  arguments_: readonly string[],
): Promise<string> {
  return await new Promise((resolve, reject) => {
    const child = spawn(command, arguments_, {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else
        reject(
          new Error(
            `GBrain exited with code ${String(code)}: ${stderr.trim()}`,
          ),
        );
    });
  });
}
