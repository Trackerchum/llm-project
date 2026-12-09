import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import { imageIdOf } from "../../chatImages";
import { ChatController } from "./ChatController";

const mockGetHistory = vi.fn();
const mockSaveHistory = vi.fn();
const mockGetImages = vi.fn();
const mockSaveImages = vi.fn();
const mockSaveArchive = vi.fn();

vi.mock("@Shared/clients/mongoClient/chatHistory", () => ({
	saveUserChatArchive: (...args: unknown[]) => mockSaveArchive(...args),
	getUserChatHistoryById: (...args: unknown[]) => mockGetHistory(...args),
	saveUserChatHistory: (...args: unknown[]) => mockSaveHistory(...args),
	getUserChatImages: (...args: unknown[]) => mockGetImages(...args),
	saveUserChatImages: (...args: unknown[]) => mockSaveImages(...args),
}));

// Authentication is covered elsewhere; here any request is signed in as user "user-1", unless a test signs out.
let mockSignedIn = true;
vi.mock("@Shared/middleware/verifyToken", () => ({
	readAccessToken: () => (mockSignedIn ? "token" : undefined),
	verifyToken: (_req: unknown, res: { locals: Record<string, unknown> }, next: () => void) => {
		res.locals.user = { id: "user-1" };
		next();
	},
}));

describe("ChatController", () => {
	const agentClient = {
		run: vi.fn(),
		runStream: vi.fn(),
		title: vi.fn(),
		generate: vi.fn(),
		listModels: vi.fn(),
	};
	const mongoClient = {} as never;
	const redisClient = {
		hashGet: vi.fn(),
		hashGetAll: vi.fn(),
		hashTakeAll: vi.fn(),
		hashSetWithExpiry: vi.fn(),
		hashDelete: vi.fn(),
		delete: vi.fn(),
		expire: vi.fn(),
	};
	let server: Server;
	let baseUrl: string;

	beforeAll(async () => {
		process.env.MCP_BASE_URL = "http://mcp-server:6001";
		const app = express();
		app.use(express.json());
		const controller = new ChatController("/chat", agentClient as never);
		controller.init(app, { mongoClient, redisClient } as never);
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
		mockGetImages.mockReset();
		mockSaveImages.mockReset();
		mockSaveArchive.mockReset();
		Object.values(redisClient).forEach((mock) => mock.mockReset());
		// Like Redis: a hash that does not exist reads as empty.
		redisClient.hashGetAll.mockResolvedValue({});
		mockSignedIn = true;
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

	it("archives the messages a compressed chat replaced, then saves the chat from its summary", async () => {
		const existing = {
			id: "chat-1",
			name: "Long chat",
			messages: [
				{ role: "system", content: "sys" },
				{ role: "user", content: "earlier", imageIds: ["img-1"] },
				{ role: "assistant", content: "answer" },
			],
		};
		mockGetHistory.mockResolvedValue(existing);
		mockGetImages.mockResolvedValue({});
		const compacted = [
			{ role: "system", content: "sys" },
			{ role: "system", content: "Summary of the conversation so far: ..." },
			{ role: "user", content: "more" },
			{ role: "assistant", content: "again" },
		];
		agentClient.run.mockResolvedValue({
			ok: true,
			data: {
				ok: true,
				response: "again",
				messages: compacted,
				compression: { summary: "The user asked earlier.", compressedMessages: 2 },
			},
		});

		const { status, body } = await chat({ prompt: "more", chatId: "chat-1", model: "llama" });

		expect(status).toBe(200);
		expect(body.compression).toEqual({ compressedAt: expect.any(String), summary: "The user asked earlier." });
		expect(mockSaveArchive).toHaveBeenCalledWith(mongoClient, "user-1", "chat-1", {
			compressedAt: body.compression.compressedAt,
			summary: "The user asked earlier.",
			messages: existing.messages,
		});
		expect(mockSaveHistory).toHaveBeenCalledWith(mongoClient, "user-1", {
			id: "chat-1",
			name: "Long chat",
			messages: compacted,
		});
		// Archived first, so a failure in between never loses a message.
		expect(mockSaveArchive.mock.invocationCallOrder[0]).toBeLessThan(mockSaveHistory.mock.invocationCallOrder[0]);
	});

	it("sends the agent how full the chat was, and saves and returns how full it is now", async () => {
		const usage = (tokens: number, messages: number) => ({
			model: "llama",
			tokens,
			messages,
			contextWindow: 8192,
			compressAt: 0.6,
			estimated: false,
		});
		const existing = {
			id: "chat-1",
			name: "Chat",
			messages: [
				{ role: "system", content: "sys" },
				{ role: "user", content: "hi" },
				{ role: "assistant", content: "hello" },
			],
			contextUsage: usage(900, 3),
		};
		mockGetHistory.mockResolvedValue(existing);
		const messages = [
			...existing.messages,
			{ role: "user", content: "more" },
			{ role: "assistant", content: "again" },
		];
		agentClient.run.mockResolvedValue({
			ok: true,
			data: { ok: true, response: "again", messages, contextUsage: usage(1400, 5) },
		});

		const { body } = await chat({ prompt: "more", chatId: "chat-1", model: "llama" });

		expect(agentClient.run.mock.calls[0][0]).toMatchObject({ contextUsage: usage(900, 3) });
		expect(mockSaveHistory).toHaveBeenCalledWith(mongoClient, "user-1", {
			id: "chat-1",
			name: "Chat",
			messages,
			contextUsage: usage(1400, 5),
		});
		expect(body.contextUsage).toEqual(usage(1400, 5));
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

	describe("with images", () => {
		const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");
		const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString("base64");
		const pngId = imageIdOf(png);
		const jpegId = imageIdOf(jpeg);

		it("sends the images to the agent, then saves them apart from the chat, which refers to them by id", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "Sums" } });
			const question = { role: "user", content: "add these up", images: [png] };
			agentClient.run.mockResolvedValue({
				ok: true,
				data: { ok: true, response: "10", messages: [question, { role: "assistant", content: "10" }] },
			});

			const { status, body } = await chat({ prompt: "add these up", chatId: "", model: "llama", images: [png] });

			expect(status).toBe(200);
			expect(agentClient.run.mock.calls[0][0].messages).toEqual([question]);
			expect(mockGetImages).not.toHaveBeenCalled();
			expect(mockSaveImages).toHaveBeenCalledWith(mongoClient, "user-1", body.chatId, { [pngId]: png });
			expect(mockSaveHistory).toHaveBeenCalledWith(mongoClient, "user-1", {
				id: body.chatId,
				name: "Sums",
				messages: [
					{ role: "user", content: "add these up", imageIds: [pngId] },
					{ role: "assistant", content: "10" },
				],
			});
			// Saved before the chat that refers to it.
			expect(mockSaveImages.mock.invocationCallOrder[0]).toBeLessThan(
				mockSaveHistory.mock.invocationCallOrder[0],
			);
		});

		it("sends a chat's earlier images back to the agent, and only saves the new ones", async () => {
			const earlier = { role: "user", content: "what is this?", imageIds: [pngId] };
			mockGetHistory.mockResolvedValue({
				id: "chat-1",
				name: "Pictures",
				messages: [earlier, { role: "assistant", content: "a chart" }],
			});
			mockGetImages.mockResolvedValue({ [pngId]: png });
			agentClient.run.mockImplementation(async (request) => ({
				ok: true,
				data: {
					ok: true,
					response: "ok",
					messages: [...request.messages, { role: "assistant", content: "ok" }],
				},
			}));

			await chat({ prompt: "and this?", chatId: "chat-1", model: "llama", images: [jpeg] });

			expect(mockGetImages).toHaveBeenCalledWith(mongoClient, "user-1", "chat-1", [pngId]);
			expect(agentClient.run.mock.calls[0][0].messages).toEqual([
				{ role: "user", content: "what is this?", images: [png] },
				{ role: "assistant", content: "a chart" },
				{ role: "user", content: "and this?", images: [jpeg] },
			]);
			expect(mockSaveImages).toHaveBeenCalledTimes(1);
			expect(mockSaveImages.mock.calls[0][3]).toEqual({ [jpegId]: jpeg });
			expect(mockSaveHistory.mock.calls[0][2].messages).toEqual([
				earlier,
				{ role: "assistant", content: "a chart" },
				{ role: "user", content: "and this?", imageIds: [jpegId] },
				{ role: "assistant", content: "ok" },
			]);
		});

		it("accepts images without text, and does not try to name the chat after them", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.run.mockResolvedValue({
				ok: true,
				data: { ok: true, response: "A chart", messages: agentMessages },
			});

			const { status, body } = await chat({ prompt: " ", chatId: "", model: "llama", images: [png] });

			expect(status).toBe(200);
			expect(agentClient.title).not.toHaveBeenCalled();
			expect(body.name).toBe("New chat");
			expect(agentClient.run.mock.calls[0][0].messages).toEqual([{ role: "user", content: "", images: [png] }]);
		});

		it("rejects anything that is not a JPEG or PNG image, and too many images", async () => {
			const gif = Buffer.from("GIF89a-image").toString("base64");
			expect(await chat({ prompt: "hi", chatId: "", model: "llama", images: [png, gif] })).toMatchObject({
				status: 400,
				body: { error: "Error, image 2 must be a JPEG or PNG image." },
			});
			expect(await chat({ prompt: "hi", chatId: "", model: "llama", images: "x" })).toMatchObject({
				status: 400,
			});
			expect(
				await chat({ prompt: "hi", chatId: "", model: "llama", images: [png, png, png, png, png] }),
			).toMatchObject({ status: 400, body: { error: "Error, a message can have at most 4 images." } });
			expect(agentClient.run).not.toHaveBeenCalled();
		});
	});

	describe("signed in with an anonymous session left over from before signing in", () => {
		const sessionId = "b".repeat(43);
		const earlierChat = { id: "anon-chat", name: "Before sign-in", messages: [{ role: "user", content: "hi" }] };
		const chatWithLeftoverSession = (body: Record<string, unknown>) =>
			fetch(`${baseUrl}/chat`, {
				method: "POST",
				headers: { "content-type": "application/json", cookie: `anonymous_session=${sessionId}` },
				body: JSON.stringify(body),
			});

		beforeEach(() => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "Greeting" } });
			agentClient.run.mockResolvedValue({
				ok: true,
				data: { ok: true, response: "Hi there", messages: agentMessages },
			});
		});

		it("moves the session's chats into the account before answering, and ends the session", async () => {
			redisClient.hashTakeAll.mockResolvedValue({
				[earlierChat.id]: JSON.stringify({ createdAt: 1, chat: earlierChat }),
			});

			const response = await chatWithLeftoverSession({ prompt: "hello", chatId: "", model: "llama" });

			expect(response.status).toBe(200);
			expect(redisClient.hashTakeAll).toHaveBeenCalledWith(`anonymous-chat-histories:${sessionId}`);
			expect(mockSaveHistory.mock.calls[0]).toEqual([mongoClient, "user-1", earlierChat]);
			// Then the new chat itself, also in the account.
			expect(mockSaveHistory.mock.calls[1][1]).toBe("user-1");
			expect(response.headers.get("set-cookie")).toMatch(/anonymous_session=;.*Expires=Thu, 01 Jan 1970/i);
		});

		it("keeps the session for a retry if the chats could not be moved, and still answers", async () => {
			redisClient.hashTakeAll.mockResolvedValue({
				[earlierChat.id]: JSON.stringify({ createdAt: 1, chat: earlierChat }),
			});
			mockSaveHistory.mockRejectedValueOnce(new Error("mongo down"));

			const response = await chatWithLeftoverSession({ prompt: "hello", chatId: "", model: "llama" });

			expect(response.status).toBe(200);
			expect(redisClient.hashSetWithExpiry).toHaveBeenCalledWith(
				`anonymous-chat-histories:${sessionId}`,
				earlierChat.id,
				JSON.stringify({ createdAt: 1, chat: earlierChat }),
				24 * 60 * 60,
			);
			expect(response.headers.get("set-cookie")).toBeNull();
		});
	});

	describe("without an access token", () => {
		beforeEach(() => {
			mockSignedIn = false;
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "Greeting" } });
			agentClient.run.mockResolvedValue({
				ok: true,
				data: { ok: true, response: "Hi there", messages: agentMessages },
			});
		});

		it("starts an anonymous session and keeps the chat in Redis, not MongoDB", async () => {
			const response = await fetch(`${baseUrl}/chat`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ prompt: "hello", chatId: "", model: "llama" }),
			});
			const body = (await response.json()) as any;

			expect(response.status).toBe(200);
			const cookie = response.headers.get("set-cookie") ?? "";
			const sessionId = /anonymous_session=([^;]+)/.exec(cookie)?.[1];
			expect(sessionId).toMatch(/^[A-Za-z0-9_-]{43}$/);
			expect(cookie).toMatch(/HttpOnly/i);
			expect(cookie).toMatch(/SameSite=Lax/i);

			expect(mockGetHistory).not.toHaveBeenCalled();
			expect(mockSaveHistory).not.toHaveBeenCalled();
			expect(redisClient.hashSetWithExpiry).toHaveBeenCalledTimes(1);
			const [key, field, value, ttl] = redisClient.hashSetWithExpiry.mock.calls[0];
			expect(key).toBe(`anonymous-chat-histories:${sessionId}`);
			expect(field).toBe(body.chatId);
			expect(JSON.parse(value).chat).toEqual({ id: body.chatId, name: "Greeting", messages: agentMessages });
			expect(ttl).toBe(24 * 60 * 60);
		});

		it("continues the chat of an existing anonymous session without starting a new one", async () => {
			const sessionId = "a".repeat(43);
			const existing = { id: "chat-1", name: "Old name", messages: [{ role: "user", content: "earlier" }] };
			redisClient.hashGet.mockResolvedValue(JSON.stringify({ createdAt: 1, chat: existing }));

			const response = await fetch(`${baseUrl}/chat`, {
				method: "POST",
				headers: { "content-type": "application/json", cookie: `anonymous_session=${sessionId}` },
				body: JSON.stringify({ prompt: "more", chatId: "chat-1", model: "llama" }),
			});

			expect(response.status).toBe(200);
			expect(response.headers.get("set-cookie")).toBeNull();
			expect(redisClient.hashGet).toHaveBeenCalledWith(`anonymous-chat-histories:${sessionId}`, "chat-1");
			expect(agentClient.run.mock.calls[0][0].messages).toEqual([
				...existing.messages,
				{ role: "user", content: "more" },
			]);
			const [, , value] = redisClient.hashSetWithExpiry.mock.calls[0];
			expect(JSON.parse(value)).toMatchObject({ createdAt: 1, chat: { id: "chat-1", name: "Old name" } });
		});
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

		it("streams the new chat's name, then the agent's progress as server-sent events, then saves and sends done", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "Greeting" } });
			agentClient.runStream.mockImplementation(async (_request, { onEvent }) => {
				// The answer takes longer than the name.
				await new Promise((resolve) => setTimeout(resolve, 20));
				onEvent({ type: "delta", content: "Hi " });
				onEvent({ type: "discard" });
				onEvent({ type: "delta", content: "Hi there" });
				return { ok: true, data: { ok: true, response: "Hi there", messages: agentMessages } };
			});

			const { status, headers, events } = await chatStream({ prompt: "hello", chatId: "", model: "llama" });

			expect(status).toBe(200);
			expect(headers.get("x-accel-buffering")).toBe("no");
			expect(events.map((event) => event.event)).toEqual(["name", "delta", "discard", "delta", "done"]);
			expect(events[0].data).toEqual({ name: "Greeting" });
			expect(events[1].data).toEqual({ type: "delta", content: "Hi " });
			const done = events[4].data;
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

		it("sends the name even if the answer finishes first", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockImplementation(
				() =>
					new Promise((resolve) =>
						setTimeout(() => resolve({ ok: true, data: { ok: true, title: "Greeting" } }), 20),
					),
			);
			agentClient.runStream.mockImplementation(async (_request, { onEvent }) => {
				onEvent({ type: "delta", content: "Hi there" });
				return { ok: true, data: { ok: true, response: "Hi there", messages: agentMessages } };
			});

			const { events } = await chatStream({ prompt: "hello", chatId: "", model: "llama" });

			expect(events.map((event) => event.event)).toEqual(["delta", "name", "done"]);
			expect(events[1].data).toEqual({ name: "Greeting" });
			expect(events[2].data).toMatchObject({ name: "Greeting" });
		});

		it("sends no name event when continuing a chat", async () => {
			mockGetHistory.mockResolvedValue({ id: "chat-1", name: "Old name", messages: [] });
			agentClient.runStream.mockResolvedValue({
				ok: true,
				data: { ok: true, response: "again", messages: agentMessages },
			});

			const { events } = await chatStream({ prompt: "more", chatId: "chat-1", model: "llama" });

			expect(agentClient.title).not.toHaveBeenCalled();
			expect(events.map((event) => event.event)).toEqual(["done"]);
			expect(events[0].data).toMatchObject({ chatId: "chat-1", name: "Old name" });
		});

		it("sends no name event when naming fails, and saves the chat under the default name", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: false, status: 502, error: "down" });
			agentClient.runStream.mockImplementation(async () => {
				await new Promise((resolve) => setTimeout(resolve, 20));
				return { ok: true, data: { ok: true, response: "Hi there", messages: agentMessages } };
			});

			const { events } = await chatStream({ prompt: "hello", chatId: "", model: "llama" });

			expect(events.map((event) => event.event)).toEqual(["done"]);
			expect(events[0].data).toMatchObject({ name: "New chat" });
		});

		it("ends the stream with an error event if the agent fails after the name was sent", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockResolvedValue({ ok: true, data: { ok: true, title: "Greeting" } });
			agentClient.runStream.mockImplementation(async () => {
				await new Promise((resolve) => setTimeout(resolve, 20));
				return { ok: false, status: 502, error: "MCP server is down" };
			});

			const { status, events } = await chatStream({ prompt: "hello", chatId: "", model: "llama" });

			expect(status).toBe(200);
			expect(events.map((event) => event.event)).toEqual(["name", "error"]);
			expect(events[1].data).toEqual({ ok: false, error: "MCP server is down" });
			expect(mockSaveHistory).not.toHaveBeenCalled();
		});

		it("answers with a plain JSON error if the agent fails before streaming anything", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			// Naming has not finished either, so nothing has been streamed.
			agentClient.title.mockReturnValue(new Promise(() => undefined));
			agentClient.runStream.mockResolvedValue({ ok: false, status: 502, error: "MCP server is down" });

			const { status, json } = await chatStream({ prompt: "hello", chatId: "", model: "llama" });

			expect(status).toBe(502);
			expect(json).toEqual({ ok: false, error: "MCP server is down" });
			expect(mockSaveHistory).not.toHaveBeenCalled();
		});

		it("ends the stream with an error event if the agent fails mid-stream, and does not persist", async () => {
			mockGetHistory.mockResolvedValue(undefined);
			agentClient.title.mockReturnValue(new Promise(() => undefined));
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
