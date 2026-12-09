import { describe, expect, it } from "vitest";
import { chunkText } from "./chunkText";

const sentence = (n: number) => `Sentence number ${n} says something.`;

describe("chunkText", () => {
	it("keeps short text in one chunk", () => {
		expect(chunkText("Hello there.\n\nSecond paragraph.")).toEqual(["Hello there.\n\nSecond paragraph."]);
	});

	it("packs paragraphs up to the target size", () => {
		const paragraphs = Array.from({ length: 10 }, (_, i) => sentence(i));
		const chunks = chunkText(paragraphs.join("\n\n"), { targetChars: 100, overlapChars: 0 });

		expect(chunks.length).toBeGreaterThan(1);
		chunks.forEach((chunk) => expect(chunk.length).toBeLessThanOrEqual(100));
		expect(chunks.join("\n\n")).toBe(paragraphs.join("\n\n"));
	});

	it("splits long paragraphs at sentences and overlaps consecutive chunks by one sentence", () => {
		const text = Array.from({ length: 12 }, (_, i) => sentence(i)).join(" ");
		const chunks = chunkText(text, { targetChars: 120, overlapChars: 60 });

		expect(chunks.length).toBeGreaterThan(2);
		for (let i = 1; i < chunks.length; i++) {
			const previousLastSentence = chunks[i - 1].split(/(?<=\.) /).pop() as string;
			expect(chunks[i].startsWith(previousLastSentence)).toBe(true);
		}
		chunks.forEach((chunk) => expect(chunk.length).toBeLessThanOrEqual(120 + 60));
	});

	it("hard-splits a sentence longer than the target", () => {
		const chunks = chunkText("x".repeat(250), { targetChars: 100, overlapChars: 0 });

		expect(chunks).toEqual(["x".repeat(100), "x".repeat(100), "x".repeat(50)]);
	});

	it("ignores text beyond maxInputChars", () => {
		expect(chunkText("abc def", { maxInputChars: 3 })).toEqual(["abc"]);
	});
});
