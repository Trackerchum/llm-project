import { describe, expect, it } from "vitest";
import { bm25Scores, tokenize } from "./bm25";
import { cosineSimilarity, rankIndexes, reciprocalRankFusion } from "./fuse";

describe("tokenize", () => {
	it("lower-cases, splits on punctuation and drops stopwords", () => {
		expect(tokenize("What is the Price of Café-Crème in 2026?")).toEqual(["price", "café", "crème", "2026"]);
	});
});

describe("bm25Scores", () => {
	it("scores documents with the query's rarer words higher", () => {
		const scores = bm25Scores("ollama embeddings", [
			"Ollama can compute embeddings with nomic-embed-text.",
			"Ollama runs language models locally.",
			"Bananas are yellow.",
		]);

		expect(scores[0]).toBeGreaterThan(scores[1]);
		expect(scores[1]).toBeGreaterThan(scores[2]);
		expect(scores[2]).toBe(0);
	});

	it("returns zeros for a query of only stopwords", () => {
		expect(bm25Scores("what is the", ["anything"])).toEqual([0]);
	});
});

describe("ranking helpers", () => {
	it("computes cosine similarity", () => {
		expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
		expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
		expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
	});

	it("ranks indexes by score, keeping ties in order", () => {
		expect(rankIndexes([0.1, 0.5, 0.5, 0.2])).toEqual([1, 2, 3, 0]);
	});

	it("fuses rankings so items near the top of either do well", () => {
		const fused = reciprocalRankFusion(
			[
				[0, 1, 2],
				[2, 1, 0],
			],
			3,
		);

		expect(fused[1]).toBeLessThan(fused[0]);
		expect(fused[0]).toBeCloseTo(fused[2]);
	});
});
