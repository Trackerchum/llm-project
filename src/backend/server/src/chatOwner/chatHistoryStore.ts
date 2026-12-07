import type { MongoClient } from "@Shared/clients/mongoClient";
import type { RedisClient } from "@Shared/clients/redisClient";
import {
	deleteUserChatHistory,
	deleteUserChatImages,
	getUserChatHistories,
	getUserChatHistoryById,
	getUserChatImages,
	saveUserChatHistory,
	saveUserChatImages,
} from "@Shared/clients/mongoClient/chatHistory";
import type { ChatHistoryEntry } from "@Shared/types/db/mongo/chatHistory";
import { getAnonymousChatTtlSeconds } from "../config/anonymousChats";
import type { ChatOwner } from "./identifyChatOwner";

/**
 * The chats of one owner, wherever they are kept. Chats are listed oldest first.
 *
 * The images attached to a chat's messages are kept apart from it, by chat and image id (base64 data by id).
 * Deleting a chat deletes its images too.
 */
export interface ChatHistoryStore {
	list(): Promise<ChatHistoryEntry[]>;
	get(chatId: string): Promise<ChatHistoryEntry | undefined>;
	save(chat: ChatHistoryEntry): Promise<void>;
	delete(chatId: string): Promise<void>;
	/** The chat's images with these ids. Ids it has no image for are left out. */
	getImages(chatId: string, imageIds: string[]): Promise<Record<string, string>>;
	/** Adds images to a chat. Save them before the chat that refers to them. */
	saveImages(chatId: string, images: Record<string, string>): Promise<void>;
}

/** A signed-in user's chats, kept in MongoDB. */
export const createUserChatHistoryStore = (mongoClient: MongoClient, userId: string): ChatHistoryStore => ({
	list: () => getUserChatHistories(mongoClient, userId),
	get: (chatId) => getUserChatHistoryById(mongoClient, userId, chatId),
	save: (chat) => saveUserChatHistory(mongoClient, userId, chat),
	delete: async (chatId) => {
		await deleteUserChatHistory(mongoClient, userId, chatId);
		await deleteUserChatImages(mongoClient, userId, chatId);
	},
	getImages: (chatId, imageIds) => getUserChatImages(mongoClient, userId, chatId, imageIds),
	saveImages: async (chatId, images) => {
		if (Object.keys(images).length > 0) {
			await saveUserChatImages(mongoClient, userId, chatId, images);
		}
	},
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

/** One anonymous chat's images, in a hash (image id → base64 data). */
export const anonymousChatImagesKey = (sessionId: string, chatId: string) =>
	`anonymous-chat-images:${sessionId}:${chatId}`;

/**
 * An anonymous session's chats, kept in one Redis hash (chat id → chat), and each chat's images in a hash of their
 * own. They all expire `ttlSeconds` after the session last listed or saved its chats.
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
				// Expiring a chat that has no images does nothing.
				await Promise.all(
					stored.map((entry) =>
						redisClient.expire(anonymousChatImagesKey(sessionId, entry.chat.id), ttlSeconds),
					),
				);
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
			await redisClient.delete(anonymousChatImagesKey(sessionId, chatId));
		},
		getImages: async (chatId, imageIds) => {
			const values = await redisClient.hashGetMany(anonymousChatImagesKey(sessionId, chatId), imageIds);
			return Object.fromEntries(
				imageIds.flatMap((imageId, index) => {
					const data = values[index];
					return data ? [[imageId, data]] : [];
				}),
			);
		},
		saveImages: async (chatId, images) => {
			if (Object.keys(images).length > 0) {
				await redisClient.hashSetManyWithExpiry(anonymousChatImagesKey(sessionId, chatId), images, ttlSeconds);
			}
		},
	};
};

/**
 * Moves every chat of an anonymous session into a user's account, oldest first, so they follow the user's existing
 * chats, along with their images. The session's chats are taken out of Redis atomically, so concurrent calls cannot
 * move them twice. If saving fails, the chats not yet moved are put back so a later call can retry, and the error is
 * rethrown. A chat's images are only deleted from Redis once the chat has been moved.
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
		const { chat } = stored[moved];
		const imagesKey = anonymousChatImagesKey(sessionId, chat.id);
		try {
			await userStore.saveImages(chat.id, await clients.redisClient.hashGetAll(imagesKey));
			await userStore.save(chat);
		} catch (error) {
			for (const entry of stored.slice(moved)) {
				await clients.redisClient.hashSetWithExpiry(key, entry.chat.id, JSON.stringify(entry), ttlSeconds);
				await clients.redisClient.expire(anonymousChatImagesKey(sessionId, entry.chat.id), ttlSeconds);
			}
			throw error;
		}
		await clients.redisClient.delete(imagesKey);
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
