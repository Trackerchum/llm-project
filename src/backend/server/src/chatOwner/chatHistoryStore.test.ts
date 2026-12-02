import { createAnonymousChatHistoryStore, moveAnonymousChatsToUser } from "./chatHistoryStore";

const mockSaveUserChatHistory = jest.fn();
jest.mock("@Shared/clients/mongoClient/chatHistory", () => ({
	saveUserChatHistory: (...args: unknown[]) => mockSaveUserChatHistory(...args),
}));

const redisClient = {
	hashGet: jest.fn(),
	hashGetAll: jest.fn(),
	hashTakeAll: jest.fn(),
	hashSetWithExpiry: jest.fn(),
	hashDelete: jest.fn(),
	expire: jest.fn(),
};
const chat = (id: string) => ({ id, name: id, messages: [] as unknown[] });
const stored = (id: string, createdAt: number) => JSON.stringify({ createdAt, chat: chat(id) });

beforeEach(() => {
	Object.values(redisClient).forEach((mock) => mock.mockReset());
	mockSaveUserChatHistory.mockReset();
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
		expect(redisClient.expire).toHaveBeenCalledWith("anonymous-chat-histories:session", 60);
	});

	it("does not create an expiry for a session with no chats", async () => {
		redisClient.hashGetAll.mockResolvedValue({});

		expect(await store.list()).toEqual([]);
		expect(redisClient.expire).not.toHaveBeenCalled();
	});

	it("deletes a single chat", async () => {
		await store.delete("a");
		expect(redisClient.hashDelete).toHaveBeenCalledWith("anonymous-chat-histories:session", "a");
	});
});
