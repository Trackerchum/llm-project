import { OllamaClient } from "./OllamaClient";
import { mcpToOllamaTools } from "./mcpToOllamaTools";

const jsonResponse = (body: unknown, init: { status?: number } = {}) =>
	new Response(JSON.stringify(body), { status: init.status ?? 200 });

describe("OllamaClient", () => {
	const fetchMock = jest.fn();
	const client = new OllamaClient("http://ollama:11434");

	beforeEach(() => {
		fetchMock.mockReset();
		global.fetch = fetchMock as unknown as typeof fetch;
	});

	it("lists model names, dropping blanks", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ models: [{ name: "a" }, { name: " " }, {}, { name: "b" }] }));

		await expect(client.listModels()).resolves.toEqual({ ok: true, models: ["a", "b"] });
		expect(fetchMock.mock.calls[0][0]).toBe("http://ollama:11434/api/tags");
	});

	it("does not list embedding models, which cannot chat", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				models: [
					{ name: "llama3.1:8b", details: { families: ["llama"] } },
					{ name: "nomic-embed-text:latest", details: { families: ["nomic-bert"] } },
					{ name: "custom-embedder", details: { families: ["bert"] } },
				],
			}),
		);

		await expect(client.listModels()).resolves.toEqual({ ok: true, models: ["llama3.1:8b"] });
	});

	it("embeds texts", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ embeddings: [[0.1], [0.2]] }));

		await expect(client.embed(["a", "b"], "nomic-embed-text")).resolves.toEqual({
			ok: true,
			embeddings: [[0.1], [0.2]],
		});
		expect(fetchMock.mock.calls[0][0]).toBe("http://ollama:11434/api/embed");
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
			model: "nomic-embed-text",
			input: ["a", "b"],
			truncate: true,
		});
	});

	it("reports embedding failures", async () => {
		fetchMock.mockResolvedValue(new Response('{"error":"model not found"}', { status: 404 }));
		await expect(client.embed(["a"], "missing")).resolves.toMatchObject({ ok: false, status: 404 });

		fetchMock.mockResolvedValue(jsonResponse({ embeddings: [] }));
		await expect(client.embed(["a"], "m")).resolves.toMatchObject({ ok: false });
	});

	it("reports non-2xx responses from listModels", async () => {
		fetchMock.mockResolvedValue(new Response("boom", { status: 500 }));

		await expect(client.listModels()).resolves.toEqual({
			ok: false,
			error: "ollama_error",
			status: 500,
			body: "boom",
		});
	});

	it("generates text", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ response: "Hello" }));

		await expect(client.generate("hi", "m")).resolves.toEqual({ ok: true, response: "Hello" });
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ model: "m", prompt: "hi", stream: false });
	});

	it("sends chat requests and returns the payload", async () => {
		const payload = { model: "m", created_at: "now", message: { role: "assistant", content: "yo" } };
		fetchMock.mockResolvedValue(jsonResponse(payload));

		const result = await client.chat({ messages: [{ role: "user", content: "hi" }] }, "m");

		expect(result).toEqual({ ok: true, response: payload });
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ model: "m", stream: false });
	});

	it("streams chat replies when given onDelta, and reassembles them", async () => {
		const toolCall = { id: "1", function: { name: "getDate", arguments: {} } };
		const lines = [
			{ model: "m", created_at: "t0", message: { role: "assistant", content: "Hel" }, done: false },
			{ model: "m", created_at: "t1", message: { role: "assistant", content: "lo" }, done: false },
			{
				model: "m",
				created_at: "t2",
				message: { role: "assistant", content: "", tool_calls: [toolCall] },
				done: false,
			},
			{ model: "m", created_at: "t3", message: { role: "assistant", content: "" }, done: true },
		];
		// Split mid-line to check that lines are reassembled across chunks.
		const text = lines.map((line) => JSON.stringify(line)).join("\n") + "\n";
		const encoded = new TextEncoder().encode(text);
		const body = new ReadableStream({
			start(controller) {
				controller.enqueue(encoded.slice(0, 30));
				controller.enqueue(encoded.slice(30));
				controller.close();
			},
		});
		fetchMock.mockResolvedValue(new Response(body, { status: 200 }));
		const onDelta = jest.fn();

		const result = await client.chat({ messages: [{ role: "user", content: "hi" }] }, "m", { onDelta });

		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ stream: true });
		expect(onDelta.mock.calls).toEqual([["Hel"], ["lo"]]);
		expect(result).toEqual({
			ok: true,
			response: {
				model: "m",
				created_at: "t0",
				message: { role: "assistant", content: "Hello", tool_calls: [toolCall] },
			},
		});
	});

	it("reports an error line in a streamed chat as a failure", async () => {
		fetchMock.mockResolvedValue(new Response('{"error":"model crashed"}\n', { status: 200 }));

		await expect(client.chat({ messages: [] }, "m", { onDelta: jest.fn() })).resolves.toEqual({
			ok: false,
			error: "ollama_error",
			statusCode: 502,
			body: "model crashed",
		});
	});

	it("maps network failures in chat to a numeric 502", async () => {
		const err = Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED", message: "refused" } });
		fetchMock.mockRejectedValue(err);

		await expect(client.chat({ messages: [] }, "m")).resolves.toEqual({
			ok: false,
			error: "fetch failed",
			statusCode: 502,
			body: "refused",
		});
	});

	it("preserves upstream HTTP status codes in chat", async () => {
		fetchMock.mockResolvedValue(new Response("nope", { status: 404 }));

		await expect(client.chat({ messages: [] }, "m")).resolves.toMatchObject({ ok: false, statusCode: 404 });
	});
});

describe("mcpToOllamaTools", () => {
	it("maps MCP tools to Ollama function tools", () => {
		expect(mcpToOllamaTools([{ name: "getDate", description: "d", inputSchema: { type: "object" } }])).toEqual([
			{ type: "function", function: { name: "getDate", description: "d", parameters: { type: "object" } } },
		]);
	});
});
