import { createAnonymousChatHistoryStore } from "./chatHistoryStore";

describe("createAnonymousChatHistoryStore", () => {
	const redisClient = {
		hashGet: jest.fn(),
		hashGetAll: jest.fn(),
		hashSetWithExpiry: jest.fn(),
		hashDelete: jest.fn(),
		expire: jest.fn(),
	};
	const store = createAnonymousChatHistoryStore(redisClient as never, "session", 60);
	const chat = (id: string) => ({ id, name: id, messages: [] as unknown[] });

	beforeEach(() => Object.values(redisClient).forEach((mock) => mock.mockReset()));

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
