import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAnonymousChatHistoryStore, moveAnonymousChatsToUser } from "./chatHistoryStore";

const mockSaveUserChatHistory = vi.fn();
const mockSaveUserChatImages = vi.fn();
const mockSaveUserChatArchive = vi.fn();
vi.mock("@Shared/clients/mongoClient/chatHistory", () => ({
	saveUserChatHistory: (...args: unknown[]) => mockSaveUserChatHistory(...args),
	saveUserChatImages: (...args: unknown[]) => mockSaveUserChatImages(...args),
	saveUserChatArchive: (...args: unknown[]) => mockSaveUserChatArchive(...args),
}));

const redisClient = {
	hashGet: vi.fn(),
	hashGetMany: vi.fn(),
	hashGetAll: vi.fn(),
	hashTakeAll: vi.fn(),
	hashSetWithExpiry: vi.fn(),
	hashSetManyWithExpiry: vi.fn(),
	hashDelete: vi.fn(),
	delete: vi.fn(),
	expire: vi.fn(),
};
const chat = (id: string) => ({ id, name: id, messages: [] as unknown[] });
const stored = (id: string, createdAt: number) => JSON.stringify({ createdAt, chat: chat(id) });
const segment = (compressedAt: string) => ({
	compressedAt,
	summary: `Summary at ${compressedAt}`,
	messages: [{ role: "user" as const, content: "Earlier question" }],
});

beforeEach(() => {
	Object.values(redisClient).forEach((mock) => mock.mockReset());
	// Like Redis: a hash that does not exist reads as empty.
	redisClient.hashGetAll.mockResolvedValue({});
	mockSaveUserChatHistory.mockReset();
	mockSaveUserChatImages.mockReset();
	mockSaveUserChatArchive.mockReset();
});

describe("moveAnonymousChatsToUser", () => {
	const mongoClient = {} as never;
	const clients = { mongoClient, redisClient: redisClient as never };

	it("takes the session's chats out of Redis and saves them to the user, oldest first", async () => {
		redisClient.hashTakeAll.mockResolvedValue({ b: stored("b", 2), a: stored("a", 1) });

		expect(await moveAnonymousChatsToUser(clients, "session", "user-1", 60)).toBe(2);
		expect(redisClient.hashTakeAll).toHaveBeenCalledWith("anonymous-chat-histories:session");
		expect(mockSaveUserChatHistory.mock.calls).toEqual([
			[mongoClient, "user-1", chat("a")],
			[mongoClient, "user-1", chat("b")],
		]);
		expect(redisClient.hashSetWithExpiry).not.toHaveBeenCalled();
	});

	it("moves each chat's images before the chat, then deletes them from Redis", async () => {
		redisClient.hashTakeAll.mockResolvedValue({ a: stored("a", 1), b: stored("b", 2) });
		redisClient.hashGetAll.mockImplementation(async (key: string) =>
			key === "anonymous-chat-images:session:a" ? { img: "data" } : {},
		);

		await moveAnonymousChatsToUser(clients, "session", "user-1", 60);

		expect(mockSaveUserChatImages.mock.calls).toEqual([[mongoClient, "user-1", "a", { img: "data" }]]);
		expect(mockSaveUserChatImages.mock.invocationCallOrder[0]).toBeLessThan(
			mockSaveUserChatHistory.mock.invocationCallOrder[0],
		);
		expect(redisClient.delete.mock.calls).toEqual([
			["anonymous-chat-images:session:a"],
			["anonymous-chat-archives:session:a"],
			["anonymous-chat-images:session:b"],
			["anonymous-chat-archives:session:b"],
		]);
	});

	it("moves each chat's archive, oldest segment first, before the chat", async () => {
		redisClient.hashTakeAll.mockResolvedValue({ a: stored("a", 1) });
		const first = segment("2026-12-01T10:00:00.000Z");
		const second = segment("2026-12-02T10:00:00.000Z");
		redisClient.hashGetAll.mockImplementation(async (key: string) =>
			key === "anonymous-chat-archives:session:a"
				? { [second.compressedAt]: JSON.stringify(second), [first.compressedAt]: JSON.stringify(first) }
				: {},
		);

		await moveAnonymousChatsToUser(clients, "session", "user-1", 60);

		expect(mockSaveUserChatArchive.mock.calls).toEqual([
			[mongoClient, "user-1", "a", first],
			[mongoClient, "user-1", "a", second],
		]);
		expect(mockSaveUserChatArchive.mock.invocationCallOrder[1]).toBeLessThan(
			mockSaveUserChatHistory.mock.invocationCallOrder[0],
		);
	});

	it("does nothing for a session with no chats", async () => {
		redisClient.hashTakeAll.mockResolvedValue({});

		expect(await moveAnonymousChatsToUser(clients, "session", "user-1", 60)).toBe(0);
		expect(mockSaveUserChatHistory).not.toHaveBeenCalled();
	});

	it("puts back the chats it could not move, then fails", async () => {
		redisClient.hashTakeAll.mockResolvedValue({ a: stored("a", 1), b: stored("b", 2), c: stored("c", 3) });
		mockSaveUserChatHistory.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("mongo down"));

		await expect(moveAnonymousChatsToUser(clients, "session", "user-1", 60)).rejects.toThrow("mongo down");
		expect(redisClient.hashSetWithExpiry.mock.calls).toEqual([
			["anonymous-chat-histories:session", "b", stored("b", 2), 60],
			["anonymous-chat-histories:session", "c", stored("c", 3), 60],
		]);
		// The images and archives of the chats put back are kept, and live as long as their chats.
		expect(redisClient.delete.mock.calls).toEqual([
			["anonymous-chat-images:session:a"],
			["anonymous-chat-archives:session:a"],
		]);
		expect(redisClient.expire.mock.calls).toEqual([
			["anonymous-chat-images:session:b", 60],
			["anonymous-chat-archives:session:b", 60],
			["anonymous-chat-images:session:c", 60],
			["anonymous-chat-archives:session:c", 60],
		]);
	});
});

describe("createAnonymousChatHistoryStore", () => {
	const store = createAnonymousChatHistoryStore(redisClient as never, "session", 60);

	it("lists chats oldest first, skips unreadable entries and extends the session's expiry", async () => {
		redisClient.hashGetAll.mockResolvedValue({
			b: JSON.stringify({ createdAt: 2, chat: chat("b") }),
			broken: "{not json",
			a: JSON.stringify({ createdAt: 1, chat: chat("a") }),
		});

		expect((await store.list()).map((entry) => entry.id)).toEqual(["a", "b"]);
		expect(redisClient.expire.mock.calls).toEqual([
			["anonymous-chat-histories:session", 60],
			["anonymous-chat-images:session:a", 60],
			["anonymous-chat-archives:session:a", 60],
			["anonymous-chat-images:session:b", 60],
			["anonymous-chat-archives:session:b", 60],
		]);
	});

	it("does not create an expiry for a session with no chats", async () => {
		redisClient.hashGetAll.mockResolvedValue({});

		expect(await store.list()).toEqual([]);
		expect(redisClient.expire).not.toHaveBeenCalled();
	});

	it("deletes a single chat, with its images and archive", async () => {
		await store.delete("a");
		expect(redisClient.hashDelete).toHaveBeenCalledWith("anonymous-chat-histories:session", "a");
		expect(redisClient.delete).toHaveBeenCalledWith("anonymous-chat-images:session:a");
		expect(redisClient.delete).toHaveBeenCalledWith("anonymous-chat-archives:session:a");
	});

	it("keeps a chat's archive in a hash of its own, read back oldest first, skipping unreadable segments", async () => {
		const first = segment("2026-12-01T10:00:00.000Z");
		const second = segment("2026-12-02T10:00:00.000Z");
		await store.archive("a", first);
		expect(redisClient.hashSetWithExpiry).toHaveBeenCalledWith(
			"anonymous-chat-archives:session:a",
			first.compressedAt,
			JSON.stringify(first),
			60,
		);

		redisClient.hashGetAll.mockImplementation(async (key: string) =>
			key === "anonymous-chat-archives:session:a"
				? { two: JSON.stringify(second), broken: "{not json", one: JSON.stringify(first) }
				: {},
		);
		expect(await store.getArchives(["a", "b"])).toEqual({ a: [first, second] });
	});

	it("keeps a chat's images in a hash of their own that expires with the session's chats", async () => {
		await store.saveImages("a", { one: "data1", two: "data2" });
		expect(redisClient.hashSetManyWithExpiry).toHaveBeenCalledWith(
			"anonymous-chat-images:session:a",
			{ one: "data1", two: "data2" },
			60,
		);

		redisClient.hashGetMany.mockResolvedValue(["data1", null]);
		expect(await store.getImages("a", ["one", "gone"])).toEqual({ one: "data1" });
		expect(redisClient.hashGetMany).toHaveBeenCalledWith("anonymous-chat-images:session:a", ["one", "gone"]);
	});
});
