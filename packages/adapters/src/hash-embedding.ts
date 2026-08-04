import { createHash } from "node:crypto";

export class HashEmbedding {
  readonly dimensions: number;

  constructor(dimensions = 128) {
    if (!Number.isInteger(dimensions) || dimensions < 8 || dimensions > 4096) {
      throw new Error("Hash embedding dimensions must be between 8 and 4096.");
    }
    this.dimensions = dimensions;
  }

  embed(content: string): readonly number[] {
    const vector = Array<number>(this.dimensions).fill(0);
    const terms = content.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    for (const term of terms) {
      const digest = createHash("sha256").update(term).digest();
      const index = digest.readUInt32BE(0) % this.dimensions;
      const sign = (digest[4]! & 1) === 0 ? 1 : -1;
      vector[index] = vector[index]! + sign;
    }
    const magnitude = Math.sqrt(
      vector.reduce((sum, value) => sum + value * value, 0),
    );
    return magnitude === 0 ? vector : vector.map((value) => value / magnitude);
  }
}
