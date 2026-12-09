import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import { AgentController } from "./AgentController";

const chatResponse = (content: string) => ({
	ok: true as const,
	response: { model: "m", created_at: "", message: { role: "assistant" as const, content } },
});

describe("AgentController (over HTTP)", () => {
	const ollama = {
		chat: vi.fn(),
		generate: vi.fn(),
		listModels: vi.fn(),
		showModel: vi.fn(),
	};
	const modelOptions = { num_ctx: 8192 };
	let server: Server;
	let baseUrl: string;

	beforeAll(async () => {
		const app = express();
		app.use(express.json());
		new AgentController("/agent", { ollama, modelOptions }).setupRoutes(app);
		await new Promise<void>((resolve) => {
			server = app.listen(0, "127.0.0.1", () => resolve());
		});
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		await new Promise((resolve) => server.close(resolve));
	});

	beforeEach(() => {
		ollama.chat.mockReset();
		ollama.generate.mockReset();
		ollama.listModels.mockReset();
		ollama.showModel.mockReset();
	});

	const post = async (path: string, body: unknown) => {
		const response = await fetch(`${baseUrl}${path}`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		return { status: response.status, body: (await response.json()) as any };
	};

	it("POST /agent/run returns the response and transcript", async () => {
		ollama.chat.mockResolvedValue(chatResponse("Hello!"));

		const { status, body } = await post("/agent/run", { model: "m", messages: [{ role: "user", content: "hi" }] });

		expect(status).toBe(200);
		expect(body.ok).toBe(true);
		expect(body.response).toBe("Hello!");
		expect(body.messages.map((message: { role: string }) => message.role)).toEqual(["system", "user", "assistant"]);
	});

	it("POST /agent/run validates the body", async () => {
		const { status, body } = await post("/agent/run", { model: "m", messages: [] });

		expect(status).toBe(400);
		expect(body).toEqual({ ok: false, error: "Error, messages must be a non-empty array." });
	});

	it("POST /agent/run forwards Ollama failures with their status", async () => {
		ollama.chat.mockResolvedValue({ ok: false, error: "ollama_error", statusCode: 404, body: "no such model" });

		const { status, body } = await post("/agent/run", { model: "m", messages: [{ role: "user", content: "hi" }] });

		expect(status).toBe(404);
		expect(body).toEqual({ ok: false, error: "ollama_error", details: { body: "no such model" } });
	});

	it("POST /agent/run reports MCP server failures as 502", async () => {
		const { status, body } = await post("/agent/run", {
			model: "m",
			messages: [{ role: "user", content: "hi" }],
			mcpServers: [{ name: "dead", url: "http://127.0.0.1:1/mcp" }],
		});

		expect(status).toBe(502);
		expect(body.error).toContain('MCP server "dead"');
		expect(ollama.chat).not.toHaveBeenCalled();
	});

	it("POST /agent/run/stream streams progress as NDJSON and ends with done", async () => {
		ollama.chat.mockImplementation(async (_chat, _model, options) => {
			options.onDelta("Hel");
			options.onDelta("lo!");
			return chatResponse("Hello!");
		});

		const response = await fetch(`${baseUrl}/agent/run/stream`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "hi" }] }),
		});
		const events = (await response.text())
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line));

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("application/x-ndjson");
		expect(events.slice(0, 2)).toEqual([
			{ type: "delta", content: "Hel" },
			{ type: "delta", content: "lo!" },
		]);
		expect(events[2]).toMatchObject({ type: "done", response: "Hello!" });
		expect(events[2].messages.map((message: { role: string }) => message.role)).toEqual([
			"system",
			"user",
			"assistant",
		]);
		expect(events).toHaveLength(3);
	});

	it("POST /agent/run/stream reports failures before any output as a plain JSON error", async () => {
		ollama.chat.mockResolvedValue({ ok: false, error: "ollama_error", statusCode: 404, body: "no such model" });

		const { status, body } = await post("/agent/run/stream", {
			model: "m",
			messages: [{ role: "user", content: "hi" }],
		});

		expect(status).toBe(404);
		expect(body).toEqual({ ok: false, error: "ollama_error", details: { body: "no such model" } });
	});

	it("POST /agent/run/stream reports failures after output as an error event", async () => {
		ollama.chat
			.mockImplementationOnce(async (_chat, _model, options) => {
				options.onDelta("Checking...");
				return {
					ok: true,
					response: {
						model: "m",
						created_at: "",
						message: {
							role: "assistant",
							content: "Checking...",
							tool_calls: [{ id: "1", function: { name: "x", arguments: {} } }],
						},
					},
				};
			})
			.mockResolvedValueOnce({ ok: false, error: "ollama_error", statusCode: 500, body: "crash" });

		const response = await fetch(`${baseUrl}/agent/run/stream`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "hi" }] }),
		});
		const events = (await response.text())
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line));

		expect(response.status).toBe(200);
		expect(events[events.length - 1]).toEqual({
			type: "error",
			statusCode: 500,
			error: "ollama_error",
			details: { body: "crash" },
		});
	});

	it("POST /agent/run/stream aborts the model request when the caller disconnects", async () => {
		let modelSignal: AbortSignal | undefined;
		let modelAborted!: () => void;
		const aborted = new Promise<void>((resolve) => {
			modelAborted = resolve;
		});
		ollama.chat.mockImplementation(async (_chat, _model, options) => {
			modelSignal = options.signal;
			options.onDelta("Hel");
			await new Promise((resolve) => options.signal.addEventListener("abort", resolve));
			modelAborted();
			return { ok: false, error: "aborted", statusCode: 502, body: "" };
		});

		const caller = new AbortController();
		const response = await fetch(`${baseUrl}/agent/run/stream`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "hi" }] }),
			signal: caller.signal,
		});
		await response.body!.getReader().read();
		caller.abort();
		await aborted;

		expect(modelSignal?.aborted).toBe(true);
	});

	it("POST /agent/run/stream validates the body", async () => {
		const { status } = await post("/agent/run/stream", { model: "m", messages: [] });
		expect(status).toBe(400);
	});

	it("POST /agent/title returns a trimmed title", async () => {
		ollama.generate.mockResolvedValue({ ok: true, response: " Cat Facts " });

		const { status, body } = await post("/agent/title", { model: "m", prompt: "Tell me about cats" });

		expect(status).toBe(200);
		expect(body).toEqual({ ok: true, title: "Cat Facts" });
	});

	it("POST /agent/generate returns the completion", async () => {
		ollama.generate.mockResolvedValue({ ok: true, response: "hi" });

		const { body } = await post("/agent/generate", { model: "m", prompt: "say hi" });

		expect(body).toEqual({ ok: true, response: "hi" });
	});

	it("sends the same model options for titles and completions as for chat, so Ollama keeps the model loaded", async () => {
		ollama.chat.mockResolvedValue(chatResponse("Hello!"));
		ollama.generate.mockResolvedValue({ ok: true, response: "Cat Facts" });

		await post("/agent/run", { model: "m", messages: [{ role: "user", content: "hi" }] });
		await post("/agent/title", { model: "m", prompt: "Tell me about cats" });
		await post("/agent/generate", { model: "m", prompt: "say hi" });

		expect(ollama.chat.mock.calls[0][0].options).toEqual(modelOptions);
		expect(ollama.generate).toHaveBeenCalledTimes(2);
		for (const call of ollama.generate.mock.calls) {
			expect(call[2]).toEqual(modelOptions);
		}
	});

	it("POST /agent/title and /generate validate the body", async () => {
		expect((await post("/agent/title", { model: "m", prompt: " " })).status).toBe(400);
		expect((await post("/agent/generate", { prompt: "x" })).status).toBe(400);
	});

	it("GET /agent/models lists models and maps failures", async () => {
		ollama.listModels.mockResolvedValueOnce({
			ok: true,
			models: [{ name: "a", parameterSize: "1.2B" }, { name: "b" }],
		});
		ollama.showModel.mockResolvedValue({ ok: true, info: { contextLength: 4096 } });
		let response = await fetch(`${baseUrl}/agent/models`);
		expect(await response.json()).toEqual({
			ok: true,
			models: ["a", "b"],
			details: [
				{ name: "a", parameterSize: "1.2B", contextLength: 4096 },
				{ name: "b", contextLength: 4096 },
			],
		});

		ollama.listModels.mockResolvedValueOnce({ ok: false, error: "fetch failed" });
		response = await fetch(`${baseUrl}/agent/models`);
		expect(response.status).toBe(502);
		expect(await response.json()).toMatchObject({ ok: false, error: "fetch failed" });
	});
});
