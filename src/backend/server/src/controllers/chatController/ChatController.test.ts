import express from "express";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import { ChatController } from "./ChatController";

const mockGetHistory = jest.fn();
const mockSaveHistory = jest.fn();

jest.mock("@Shared/clients/mongoClient/chatHistory", () => ({
	getUserChatHistoryById: (...args: unknown[]) => mockGetHistory(...args),
	saveUserChatHistory: (...args: unknown[]) => mockSaveHistory(...args),
}));

// Authentication is covered elsewhere; here the token check just identifies user "user-1".
jest.mock("@Shared/middleware/verifyToken", () => ({
	verifyToken: (_req: unknown, res: { locals: Record<string, unknown> }, next: () => void) => {
		res.locals.user = { id: "user-1" };
		next();
	},
}));

describe("ChatController", () => {
	const agentClient = {
		run: jest.fn(),
		runStream: jest.fn(),
		title: jest.fn(),
		generate: jest.fn(),
		listModels: jest.fn(),
	};
	const mongoClient = {} as never;
	let server: Server;
	let baseUrl: string;

	beforeAll(async () => {
		process.env.MCP_BASE_URL = "http://mcp-server:6001";
		const app = express();
		app.use(express.json());
		const controller = new ChatController("/chat", agentClient as never);
		controller.init(app, { mongoClient } as never);
		await new Promise<void>((resolve) => {
			server = app.listen(0, "127.0.0.1", () => resolve());
		});
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		await new Promise((resolve) => server.close(resolve));
	});

	beforeEach(() => {
		Object.values(agentClient).forEach((mock) => mock.mockReset());
		mockGetHistory.mockReset();
		mockSaveHistory.mockReset();
		agentClient.listModels.mockResolvedValue({ ok: true, data: { ok: true, models: ["llama"] } });
	});

	const chat = async (body: Record<string, unknown>) => {
		const response = await fetch(`${baseUrl}/chat`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		return { status: response.status, body: (await response.json()) as any };
	};

	const agentMessages = [
		{ role: "system", content: "sys" },
		{ role: "user", content: "hello" },
		{ role: "assistant", content: "Hi there" },
	];

	it("starts a new chat: names it, runs the agent with the MCP servers, and persists the transcript", async () => {
		mockGetHistory.mockResolvedValue(undefined);
		agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "Greeting" } });
		agentClient.run.mockResolvedValue({
			ok: true,
			data: { ok: true, response: "Hi there", messages: agentMessages },
		});

		const { status, body } = await chat({ prompt: "hello", chatId: "", model: "llama" });

		expect(status).toBe(200);
		expect(body).toMatchObject({ ok: true, response: "Hi there", name: "Greeting" });
		expect(body.chatId).toEqual(expect.any(String));

		expect(agentClient.title).toHaveBeenCalledWith({ model: "llama", prompt: "hello" });
		expect(agentClient.run).toHaveBeenCalledWith({
			model: "llama",
			messages: [{ role: "user", content: "hello" }],
			mcpServers: [{ name: "main", url: "http://mcp-server:6001/mcp" }],
		});
		expect(mockSaveHistory).toHaveBeenCalledWith(mongoClient, "user-1", {
			id: body.chatId,
			name: "Greeting",
			messages: agentMessages,
		});
	});

	it("continues an existing chat without renaming it", async () => {
		const existing = {
			id: "chat-1",
			name: "Old name",
			messages: [
				{ role: "system", content: "sys" },
				{ role: "user", content: "earlier" },
				{ role: "assistant", content: "answer" },
			],
		};
		mockGetHistory.mockResolvedValue(existing);
		agentClient.run.mockResolvedValue({
			ok: true,
			data: { ok: true, response: "again", messages: [...agentMessages] },
		});

		const { body } = await chat({ prompt: "more", chatId: "chat-1", model: "llama" });

		expect(agentClient.title).not.toHaveBeenCalled();
		expect(agentClient.run.mock.calls[0][0].messages).toEqual([
			...existing.messages,
			{ role: "user", content: "more" },
		]);
		expect(body).toMatchObject({ chatId: "chat-1", name: "Old name" });
		expect(mockSaveHistory.mock.calls[0][2]).toMatchObject({ id: "chat-1", name: "Old name" });
	});

	it("falls back to a default name when titling fails", async () => {
		mockGetHistory.mockResolvedValue(undefined);
		agentClient.title.mockResolvedValue({ ok: false, status: 502, error: "down" });
		agentClient.run.mockResolvedValue({
			ok: true,
			data: { ok: true, response: "Hi there", messages: agentMessages },
		});

		const { status, body } = await chat({ prompt: "hello", chatId: "", model: "llama" });

		expect(status).toBe(200);
		expect(body.name).toBe("New chat");
	});

	it("rejects unavailable models without running the agent", async () => {
		const { status, body } = await chat({ prompt: "hello", chatId: "", model: "nope" });

		expect(status).toBe(400);
		expect(body).toMatchObject({ ok: false, model: "nope", availableModels: ["llama"] });
		expect(agentClient.run).not.toHaveBeenCalled();
	});

	it("forwards agent failures and does not persist", async () => {
		mockGetHistory.mockResolvedValue(undefined);
		agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "T" } });
		agentClient.run.mockResolvedValue({ ok: false, status: 502, error: "MCP server is down" });

		const { status, body } = await chat({ prompt: "hello", chatId: "", model: "llama" });

		expect(status).toBe(502);
		expect(body).toEqual({ ok: false, error: "MCP server is down" });
		expect(mockSaveHistory).not.toHaveBeenCalled();
	});

	it("forwards model-listing failures", async () => {
		agentClient.listModels.mockResolvedValue({ ok: false, status: 502, error: "ollama down" });

		const { status, body } = await chat({ prompt: "hello", chatId: "", model: "llama" });

		expect(status).toBe(502);
		expect(body).toEqual({ ok: false, error: "ollama down" });
	});

	it("validates the body", async () => {
		const { status } = await chat({ prompt: "", chatId: "", model: "llama" });
		expect(status).toBe(400);
	});

	describe("POST /chat/stream", () => {
		const chatStream = async (body: Record<string, unknown>) => {
			const response = await fetch(`${baseUrl}/chat/stream`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body),
			});
			const text = await response.text();
			const isStream = (response.headers.get("content-type") ?? "").includes("text/event-stream");
			const events = isStream
				? text
						.split("\n\n")
						.filter(Boolean)
						.map((block) => {
							const [eventLine, dataLine] = block.split("\n");
							return {
								event: eventLine.replace("event: ", ""),
								data: JSON.parse(dataLine.replace("data: ", "")),
							};
						})
				: [];
			return {
				status: response.status,
				headers: response.headers,
				events,
				json: isStream ? undefined : JSON.parse(text),
			};
		};

		it("streams the agent's progress as server-sent events, then saves and sends done", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "Greeting" } });
			agentClient.runStream.mockImplementation(async (_request, { onEvent }) => {
				onEvent({ type: "delta", content: "Hi " });
				onEvent({ type: "discard" });
				onEvent({ type: "delta", content: "Hi there" });
				return { ok: true, data: { ok: true, response: "Hi there", messages: agentMessages } };
			});

			const { status, headers, events } = await chatStream({ prompt: "hello", chatId: "", model: "llama" });

			expect(status).toBe(200);
			expect(headers.get("x-accel-buffering")).toBe("no");
			expect(events.map((event) => event.event)).toEqual(["delta", "discard", "delta", "done"]);
			expect(events[0].data).toEqual({ type: "delta", content: "Hi " });
			const done = events[3].data;
			expect(done).toMatchObject({ ok: true, response: "Hi there", name: "Greeting" });
			expect(agentClient.runStream.mock.calls[0][0]).toEqual({
				model: "llama",
				messages: [{ role: "user", content: "hello" }],
				mcpServers: [{ name: "main", url: "http://mcp-server:6001/mcp" }],
			});
			expect(mockSaveHistory).toHaveBeenCalledWith(mongoClient, "user-1", {
				id: done.chatId,
				name: "Greeting",
				messages: agentMessages,
			});
		});

		it("answers with a plain JSON error if the agent fails before streaming anything", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "T" } });
			agentClient.runStream.mockResolvedValue({ ok: false, status: 502, error: "MCP server is down" });

			const { status, json } = await chatStream({ prompt: "hello", chatId: "", model: "llama" });

			expect(status).toBe(502);
			expect(json).toEqual({ ok: false, error: "MCP server is down" });
			expect(mockSaveHistory).not.toHaveBeenCalled();
		});

		it("ends the stream with an error event if the agent fails mid-stream, and does not persist", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "T" } });
			agentClient.runStream.mockImplementation(async (_request, { onEvent }) => {
				onEvent({ type: "delta", content: "Hi" });
				return { ok: false, status: 500, error: "model crashed" };
			});

			const { status, events } = await chatStream({ prompt: "hello", chatId: "", model: "llama" });

			expect(status).toBe(200);
			expect(events.map((event) => event.event)).toEqual(["delta", "error"]);
			expect(events[1].data).toEqual({ ok: false, error: "model crashed" });
			expect(mockSaveHistory).not.toHaveBeenCalled();
		});

		it("treats a client disconnect as a cancel: aborts the agent run and saves nothing", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "T" } });
			let agentSignal: AbortSignal | undefined;
			let runSettled!: () => void;
			const settled = new Promise<void>((resolve) => {
				runSettled = resolve;
			});
			agentClient.runStream.mockImplementation(async (_request, { onEvent, signal }) => {
				agentSignal = signal;
				onEvent({ type: "delta", content: "Hi" });
				// Like the real client: a finished run comes back even if the cancel raced it.
				await new Promise((resolve) => signal.addEventListener("abort", resolve));
				setImmediate(runSettled);
				return { ok: true, data: { ok: true, response: "Hi there", messages: agentMessages } };
			});

			const browser = new AbortController();
			const response = await fetch(`${baseUrl}/chat/stream`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ prompt: "hello", chatId: "", model: "llama" }),
				signal: browser.signal,
			});
			const reader = response.body!.getReader();
			await reader.read(); // the first delta
			browser.abort();
			await settled;

			expect(agentSignal?.aborted).toBe(true);
			expect(mockSaveHistory).not.toHaveBeenCalled();
		});

		it("validates the body like POST /chat", async () => {
			const { status } = await chatStream({ prompt: "", chatId: "", model: "llama" });
			expect(status).toBe(400);
		});
	});
});
