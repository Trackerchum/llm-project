import type { MongoClient } from "@Shared/clients/mongoClient";
import type { RedisClient } from "@Shared/clients/redisClient";
import {
	deleteUserChatHistory,
	getUserChatHistories,
	getUserChatHistoryById,
	saveUserChatHistory,
} from "@Shared/clients/mongoClient/chatHistory";
import type { ChatHistoryEntry } from "@Shared/types/db/mongo/chatHistory";
import { getAnonymousChatTtlSeconds } from "../config/anonymousChats";
import type { ChatOwner } from "./identifyChatOwner";

/** The chats of one owner, wherever they are kept. Chats are listed oldest first. */
export interface ChatHistoryStore {
	list(): Promise<ChatHistoryEntry[]>;
	get(chatId: string): Promise<ChatHistoryEntry | undefined>;
	save(chat: ChatHistoryEntry): Promise<void>;
	delete(chatId: string): Promise<void>;
}

/** A signed-in user's chats, kept in MongoDB. */
export const createUserChatHistoryStore = (mongoClient: MongoClient, userId: string): ChatHistoryStore => ({
	list: () => getUserChatHistories(mongoClient, userId),
	get: (chatId) => getUserChatHistoryById(mongoClient, userId, chatId),
	save: (chat) => saveUserChatHistory(mongoClient, userId, chat),
	delete: (chatId) => deleteUserChatHistory(mongoClient, userId, chatId),
});

type StoredAnonymousChat = { createdAt: number; chat: ChatHistoryEntry };

const parseStoredChat = (value: string | null | undefined): StoredAnonymousChat | undefined => {
	if (!value) {
		return undefined;
	}
	try {
		const parsed = JSON.parse(value) as StoredAnonymousChat;
		return parsed && typeof parsed === "object" && parsed.chat ? parsed : undefined;
	} catch {
		return undefined;
	}
};

/** Parses a session's hash, skipping unreadable entries, oldest chat first (Redis does not keep fields in order). */
const parseStoredChats = (fields: Record<string, string>): StoredAnonymousChat[] =>
	Object.values(fields)
		.map(parseStoredChat)
		.filter((entry): entry is StoredAnonymousChat => entry !== undefined)
		.sort((a, b) => a.createdAt - b.createdAt);

export const anonymousChatsKey = (sessionId: string) => `anonymous-chat-histories:${sessionId}`;

/**
 * An anonymous session's chats, kept in one Redis hash (chat id → chat). The hash expires `ttlSeconds` after the
 * session last listed or saved its chats.
 */
export const createAnonymousChatHistoryStore = (
	redisClient: RedisClient,
	sessionId: string,
	ttlSeconds: number,
): ChatHistoryStore => {
	const key = anonymousChatsKey(sessionId);

	return {
		list: async () => {
			const stored = parseStoredChats(await redisClient.hashGetAll(key));
			if (stored.length > 0) {
				await redisClient.expire(key, ttlSeconds);
			}
			return stored.map((entry) => entry.chat);
		},
		get: async (chatId) => parseStoredChat(await redisClient.hashGet(key, chatId))?.chat,
		save: async (chat) => {
			const existing = parseStoredChat(await redisClient.hashGet(key, chat.id));
			const stored: StoredAnonymousChat = { createdAt: existing?.createdAt ?? Date.now(), chat };
			await redisClient.hashSetWithExpiry(key, chat.id, JSON.stringify(stored), ttlSeconds);
		},
		delete: async (chatId) => {
			await redisClient.hashDelete(key, chatId);
		},
	};
};

/**
 * Moves every chat of an anonymous session into a user's account, oldest first, so they follow the user's existing
 * chats. The session's chats are taken out of Redis atomically, so concurrent calls cannot move them twice. If saving
 * fails, the chats not yet moved are put back so a later call can retry, and the error is rethrown.
 *
 * @returns how many chats were moved.
 */
export const moveAnonymousChatsToUser = async (
	clients: { mongoClient: MongoClient; redisClient: RedisClient },
	sessionId: string,
	userId: string,
	ttlSeconds = getAnonymousChatTtlSeconds(),
): Promise<number> => {
	const key = anonymousChatsKey(sessionId);
	const stored = parseStoredChats(await clients.redisClient.hashTakeAll(key));
	const userStore = createUserChatHistoryStore(clients.mongoClient, userId);

	for (let moved = 0; moved < stored.length; moved++) {
		try {
			await userStore.save(stored[moved].chat);
		} catch (error) {
			for (const entry of stored.slice(moved)) {
				await clients.redisClient.hashSetWithExpiry(key, entry.chat.id, JSON.stringify(entry), ttlSeconds);
			}
			throw error;
		}
	}
	return stored.length;
};

export const createChatHistoryStore = (
	owner: ChatOwner,
	clients: { mongoClient: MongoClient; redisClient: RedisClient },
): ChatHistoryStore =>
	owner.kind === "user"
		? createUserChatHistoryStore(clients.mongoClient, owner.userId)
		: createAnonymousChatHistoryStore(clients.redisClient, owner.sessionId, getAnonymousChatTtlSeconds());
