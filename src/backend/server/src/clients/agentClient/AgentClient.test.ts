import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentClient } from "./AgentClient";

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("AgentClient", () => {
	const fetchMock = vi.fn();
	const client = new AgentClient("http://agent-server:7001", "agent-secret");

	beforeEach(() => {
		fetchMock.mockReset();
		global.fetch = fetchMock as unknown as typeof fetch;
	});

	it("posts runs to /agent/run and returns the payload", async () => {
		const payload = { ok: true, response: "hi", messages: [] as unknown[] };
		fetchMock.mockResolvedValue(jsonResponse(payload));
		const request = { model: "m", messages: [{ role: "user" as const, content: "hi" }] };

		const result = await client.run(request);

		expect(result).toEqual({ ok: true, data: payload });
		expect(fetchMock.mock.calls[0][0]).toBe("http://agent-server:7001/agent/run");
		expect(fetchMock.mock.calls[0][1].method).toBe("POST");
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(request);
	});

	it("sends the shared secret on every request", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ ok: true, models: [] }));

		await client.listModels();
		await client.title({ model: "m", prompt: "p" });

		for (const call of fetchMock.mock.calls) {
			expect(call[1].headers["X-Agent-Token"]).toBe("agent-secret");
		}
		expect(fetchMock.mock.calls[0][1].headers["Content-Type"]).toBeUndefined();
		expect(fetchMock.mock.calls[1][1].headers["Content-Type"]).toBe("application/json");
	});

	it("gets models without a body", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ ok: true, models: ["a"] }));

		const result = await client.listModels();

		expect(result).toEqual({ ok: true, data: { ok: true, models: ["a"] } });
		expect(fetchMock.mock.calls[0][0]).toBe("http://agent-server:7001/agent/models");
		expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
	});

	it("calls title and generate", async () => {
		fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, title: "T" }));
		fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, response: "R" }));

		expect(await client.title({ model: "m", prompt: "p" })).toEqual({ ok: true, data: { ok: true, title: "T" } });
		expect(await client.generate({ model: "m", prompt: "p" })).toEqual({
			ok: true,
			data: { ok: true, response: "R" },
		});
		expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
			"http://agent-server:7001/agent/title",
			"http://agent-server:7001/agent/generate",
		]);
	});

	it("passes through error status, message and details from the agent", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ ok: false, error: "ollama_error", details: { body: "x" } }, 404));

		await expect(client.run({ model: "m", messages: [] })).resolves.toEqual({
			ok: false,
			status: 404,
			error: "ollama_error",
			details: { body: "x" },
		});
	});

	it("reports an unreachable agent as 502 instead of throwing", async () => {
		fetchMock.mockRejectedValue(new Error("connect ECONNREFUSED"));

		await expect(client.listModels()).resolves.toMatchObject({
			ok: false,
			status: 502,
			error: expect.stringContaining("ECONNREFUSED"),
		});
	});

	describe("runStream", () => {
		const ndjsonResponse = (events: unknown[]) =>
			new Response(events.map((event) => JSON.stringify(event)).join("\n") + "\n", {
				headers: { "content-type": "application/x-ndjson" },
			});
		const request = { model: "m", messages: [{ role: "user" as const, content: "hi" }] };

		it("forwards progress events and resolves with the done event", async () => {
			fetchMock.mockResolvedValue(
				ndjsonResponse([
					{ type: "delta", content: "Hi" },
					{ type: "tool_call", name: "getDate" },
					{ type: "done", response: "Hi", messages: [] },
				]),
			);
			const onEvent = vi.fn();

			const result = await client.runStream(request, { onEvent });

			expect(fetchMock.mock.calls[0][0]).toBe("http://agent-server:7001/agent/run/stream");
			expect(fetchMock.mock.calls[0][1].headers["X-Agent-Token"]).toBe("agent-secret");
			expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
				{ type: "delta", content: "Hi" },
				{ type: "tool_call", name: "getDate" },
			]);
			expect(result).toEqual({ ok: true, data: { ok: true, response: "Hi", messages: [] } });
		});

		it("resolves an error event as a failure with its status", async () => {
			fetchMock.mockResolvedValue(
				ndjsonResponse([
					{ type: "delta", content: "Hi" },
					{ type: "error", statusCode: 500, error: "ollama_error", details: { body: "x" } },
				]),
			);

			await expect(client.runStream(request, { onEvent: vi.fn() })).resolves.toEqual({
				ok: false,
				status: 500,
				error: "ollama_error",
				details: { body: "x" },
			});
		});

		it("handles a plain JSON error from before the stream started", async () => {
			fetchMock.mockResolvedValue(jsonResponse({ ok: false, error: "MCP down" }, 502));

			await expect(client.runStream(request, { onEvent: vi.fn() })).resolves.toEqual({
				ok: false,
				status: 502,
				error: "MCP down",
				details: undefined,
			});
		});

		it("reports a stream that ends without a result as 502", async () => {
			fetchMock.mockResolvedValue(ndjsonResponse([{ type: "delta", content: "Hi" }]));

			await expect(client.runStream(request, { onEvent: vi.fn() })).resolves.toMatchObject({
				ok: false,
				status: 502,
			});
		});
	});

	it("reports unreadable and unexpected responses as 502", async () => {
		fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 500 }));
		await expect(client.listModels()).resolves.toMatchObject({ ok: false, status: 502 });

		fetchMock.mockResolvedValueOnce(jsonResponse({ hello: "world" }));
		await expect(client.listModels()).resolves.toMatchObject({ ok: false, status: 502 });
	});
});
