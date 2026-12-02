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
