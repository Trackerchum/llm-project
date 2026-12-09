import { describe, expect, it } from "vitest";
import { Message } from "../../contracts";
import { RetrievedContext } from "../../rag";
import { recordSearch, showSearchRecords } from "./searchRecords";

const context: RetrievedContext = {
	queries: ["q"],
	sources: [
		{ id: 1, title: "One", url: "https://one.com" },
		{ id: 2, title: "Two", url: "https://two.com" },
	],
	passages: [
		{ sourceId: 1, text: "First passage of one." },
		{ sourceId: 1, text: "Second passage of one." },
		{ sourceId: 2, text: "x".repeat(2000) },
	],
};

describe("recordSearch", () => {
	it("keeps only the cited sources", () => {
		expect(recordSearch(context, "Answer [1].", "today")).toEqual({
			searchedOn: "today",
			sources: [{ id: 1, title: "One", url: "https://one.com" }],
			passages: [{ sourceId: 1, text: "First passage of one. … Second passage of one." }],
		});
	});

	it("keeps every source if none was cited, shortening long passages", () => {
		const record = recordSearch(context, "Answer.", "today");

		expect(record?.sources.map((source) => source.id)).toEqual([1, 2]);
		expect(record?.passages[1].text.length).toBeLessThanOrEqual(600);
		expect(record?.passages[1].text.endsWith("…")).toBe(true);
	});

	it("records nothing when the search found nothing", () => {
		expect(recordSearch({ queries: ["q"], sources: [], passages: [] }, "Answer.", "today")).toBeUndefined();
	});
});

describe("showSearchRecords", () => {
	it("renders messages with records for the model, and puts the originals back", () => {
		const withRecord: Message = {
			role: "user",
			content: "Question?",
			webSearch: {
				searchedOn: "today",
				sources: [{ id: 1, title: "One", url: "https://one.com" }],
				passages: [{ sourceId: 1, text: "Evidence." }],
			},
		};
		const plain: Message = { role: "user", content: "Plain" };
		const messages = [withRecord, plain];

		const restore = showSearchRecords(messages);

		expect(messages[0]).toEqual({
			role: "user",
			content:
				"Question?\n\n(Web search results the answer was based on, searched on today:\n\n" +
				"[1] One\nURL: https://one.com\nEvidence.)",
		});
		expect(messages[1]).toBe(plain);
		restore();
		expect(messages).toEqual([withRecord, plain]);
	});
});
