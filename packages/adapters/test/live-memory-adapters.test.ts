import { describe, expect, it } from "vitest";
import { parseGBrainSearch } from "../src/gbrain-memory.js";
import { HashEmbedding } from "../src/hash-embedding.js";

describe("live memory adapter primitives", () => {
  it("creates deterministic normalized local embeddings", () => {
    const embedding = new HashEmbedding(32);
    const first = embedding.embed("approved PostgreSQL decision");
    const second = embedding.embed("approved PostgreSQL decision");
    const magnitude = Math.sqrt(
      first.reduce((sum, value) => sum + value * value, 0),
    );

    expect(first).toEqual(second);
    expect(first).toHaveLength(32);
    expect(magnitude).toBeCloseTo(1);
    expect(embedding.embed("different content")).not.toEqual(first);
  });

  it("parses GBrain keyword search headers without trusting excerpts", () => {
    expect(
      parseGBrainSearch(
        [
          "[1.2500] eval/conductor/0001 -- # First result",
          "",
          "An arbitrary multiline excerpt",
          "[0.7500] eval/conductor/0002 -- # Second result",
        ].join("\n"),
      ),
    ).toEqual([
      { slug: "eval/conductor/0001", score: 1.25 },
      { slug: "eval/conductor/0002", score: 0.75 },
    ]);
  });
});
