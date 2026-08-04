import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ArtifactRecord, ArtifactStore } from "@conductor/contracts";

export class FileArtifactStore implements ArtifactStore {
  readonly #root: string;
  readonly #now: () => Date;

  constructor(root: string, now: () => Date = () => new Date()) {
    this.#root = resolve(root);
    this.#now = now;
  }

  async putJson(id: string, value: unknown): Promise<ArtifactRecord> {
    assertArtifactId(id);
    await mkdir(this.#root, { recursive: true });
    const path = join(this.#root, `${id}.json`);
    const contents = `${JSON.stringify(value, null, 2)}\n`;
    const temporary = join(this.#root, `.${id}.${process.pid}.tmp`);
    await writeFile(temporary, contents, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, path);
    return this.#record(id, path, contents);
  }

  async get(id: string): Promise<ArtifactRecord | undefined> {
    assertArtifactId(id);
    const path = join(this.#root, `${id}.json`);
    try {
      const contents = await readFile(path, "utf8");
      return this.#record(id, path, contents);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return undefined;
      }
      throw error;
    }
  }

  async #record(
    id: string,
    path: string,
    contents: string,
  ): Promise<ArtifactRecord> {
    const metadata = await stat(path);
    return {
      id,
      mediaType: "application/json",
      uri: path,
      sha256: createHash("sha256").update(contents).digest("hex"),
      sizeBytes: Buffer.byteLength(contents),
      createdAt: (metadata.birthtimeMs > 0
        ? metadata.birthtime
        : this.#now()
      ).toISOString(),
    };
  }
}

function assertArtifactId(id: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(id)) {
    throw new Error(`Unsafe artifact identifier: ${id}`);
  }
}
