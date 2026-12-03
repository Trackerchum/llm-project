import { Message } from "../../contracts";
import { RetrievedContext } from "../../rag";
import { augmentWithResults } from "./augmentWithResults";
import { citedSourceIds, formatSourceList } from "./citeSources";
import { parsePlan, planWebSearch } from "./planWebSearch";

const chatReply = (content: string) => ({
	ok: true as const,
	response: { model: "m", created_at: "", message: { role: "assistant" as const, content } },
});

const sources = [
	{ id: 1, title: "One", url: "https://one.com" },
	{ id: 2, title: "Two", url: "https://two.com" },
	{ id: 3, title: "Three", url: "https://three.com" },
];

describe("parsePlan", () => {
	it("reads the plan, tolerating text around the JSON", () => {
		expect(parsePlan('Sure: {"search": true, "queries": ["ab", " cd  ef ", "ab", "", "2026"]} done')).toEqual({
			search: true,
			queries: ["ab", "cd ef"],
		});
	});

	it("caps the number of queries", () => {
		expect(parsePlan('{"search": true, "queries": ["aa", "bb", "cc", "dd"]}')?.queries).toEqual(["aa", "bb", "cc"]);
	});

	it("returns null for a reply that is not a plan", () => {
		expect(parsePlan("I think you should search")).toBeNull();
		expect(parsePlan("{not json}")).toBeNull();
	});
});

describe("planWebSearch", () => {
	const messages: Message[] = [
		{ role: "system", content: "sys" },
		{ role: "user", content: "Who won the 2026 world cup?" },
		{ role: "assistant", content: "", tool_calls: [{ id: "1", function: { name: "x", arguments: {} } }] },
		{ role: "assistant", content: "Spain won it." },
		{ role: "user", content: "Who was their captain?" },
	];
	const tools = [{ type: "function" as const, function: { name: "getDate" } }];
	const plan = (reply: unknown, mode: "auto" | "always" = "auto") => {
		const chat = jest.fn().mockResolvedValue(reply);
		return {
			chat,
			result: planWebSearch({
				ollama: { chat },
				model: "m",
				messages,
				tools,
				mode,
				today: "Thursday, 3 December 2026",
				modelOptions: { num_ctx: 8192 },
			}),
		};
	};

	it("asks with a JSON schema, sending the conversation as the answer will (to share its prompt prefix)", async () => {
		const { chat, result } = plan(chatReply('{"search": true, "queries": ["Spain 2026 world cup captain"]}'));

		await expect(result).resolves.toEqual({ search: true, queries: ["Spain 2026 world cup captain"] });
		const [request, model] = chat.mock.calls[0];
		expect(model).toBe("m");
		expect(request.format).toMatchObject({ type: "object", required: ["search", "queries"] });
		expect(request.options).toEqual({ num_ctx: 8192, temperature: 0 });
		expect(request.tools).toBe(tools);
		// Everything before the latest message is unchanged; the latest message becomes the planning request.
		expect(request.messages.slice(0, 4)).toEqual(messages.slice(0, 4));
		expect(request.messages).toHaveLength(5);
		const planning = request.messages[4];
		expect(planning.role).toBe("user");
		expect(planning.content).toContain("Today is Thursday, 3 December 2026.");
		expect(planning.content.endsWith("Message: Who was their captain?")).toBe(true);
	});

	it("does not search when the model says no, unless the mode is always", async () => {
		await expect(plan(chatReply('{"search": false, "queries": []}')).result).resolves.toEqual({
			search: false,
			queries: [],
		});
		await expect(plan(chatReply('{"search": false, "queries": []}'), "always").result).resolves.toEqual({
			search: true,
			queries: ["Who was their captain?"],
		});
	});

	it("does not search on an unreadable or failed reply, unless the mode is always", async () => {
		await expect(plan(chatReply("nonsense")).result).resolves.toEqual({ search: false, queries: [] });
		const failed = { ok: false, error: "ollama_error", statusCode: 500, body: "" };
		await expect(plan(failed).result).resolves.toEqual({ search: false, queries: [] });
		await expect(plan(failed, "always").result).resolves.toEqual({
			search: true,
			queries: ["Who was their captain?"],
		});
	});

	it("searches for the message itself when the model wants to search but wrote no queries", async () => {
		await expect(plan(chatReply('{"search": true, "queries": []}')).result).resolves.toEqual({
			search: true,
			queries: ["Who was their captain?"],
		});
	});
});

describe("augmentWithResults", () => {
	const context: RetrievedContext = {
		queries: ["q"],
		sources: sources.slice(0, 2),
		passages: [
			{ sourceId: 1, text: "First passage." },
			{ sourceId: 1, text: "Second passage." },
			{ sourceId: 2, text: "Other passage." },
		],
	};

	it("puts numbered sources before the question with citation instructions", () => {
		const augmented = augmentWithResults("What happened?", context, "today");

		expect(augmented).toContain(
			"[1] One\nURL: https://one.com\nFirst passage.\n…\nSecond passage.\n\n[2] Two\nURL: https://two.com\nOther passage.",
		);
		expect(augmented).toContain("like [1]");
		expect(augmented.endsWith("Message: What happened?")).toBe(true);
	});

	it("tells the model when the search found nothing", () => {
		const augmented = augmentWithResults("What happened?", { queries: ["q"], sources: [], passages: [] }, "today");

		expect(augmented.startsWith("What happened?\n\n(A web search")).toBe(true);
	});
});

describe("citeSources", () => {
	it("finds cited ids in order, including grouped citations, ignoring unknown ones", () => {
		expect(citedSourceIds("A [2]. B [1, 3]. C [9]. D [2].", sources)).toEqual([2, 1, 3]);
	});

	it("lists the cited sources, or all of them if none were cited", () => {
		expect(formatSourceList("Answer [2].", sources)).toBe("\n\nSources:\n[2] Two - https://two.com");
		expect(formatSourceList("Answer.", sources.slice(0, 2))).toBe(
			"\n\nSources:\n[1] One - https://one.com\n[2] Two - https://two.com",
		);
		expect(formatSourceList("Answer.", [])).toBe("");
	});
});
