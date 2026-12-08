import type { MongoClient } from "@Shared/clients/mongoClient";
import type { RedisClient } from "@Shared/clients/redisClient";
import {
	deleteUserChatArchives,
	deleteUserChatHistory,
	deleteUserChatImages,
	getUserChatArchives,
	getUserChatHistories,
	getUserChatHistoryById,
	getUserChatImages,
	saveUserChatArchive,
	saveUserChatHistory,
	saveUserChatImages,
} from "@Shared/clients/mongoClient/chatHistory";
import type { ArchivedChatSegment, ChatHistoryEntry } from "@Shared/types/db/mongo/chatHistory";
import { getAnonymousChatTtlSeconds } from "../config/anonymousChats";
import type { ChatOwner } from "./identifyChatOwner";

/**
 * The chats of one owner, wherever they are kept. Chats are listed oldest first.
 *
 * The images attached to a chat's messages are kept apart from it, by chat and image id (base64 data by id). So are
 * the messages a chat archived when it was compressed to fit the model's context window. Deleting a chat deletes its
 * images and archive too.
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
	/** The archived segments of these chats, by chat id, oldest first. Chats with none are left out. */
	getArchives(chatIds: string[]): Promise<Record<string, ArchivedChatSegment[]>>;
	/** Adds a segment to a chat's archive. Save it before the compressed chat, so no message is ever lost. */
	archive(chatId: string, segment: ArchivedChatSegment): Promise<void>;
}

/** A signed-in user's chats, kept in MongoDB. */
export const createUserChatHistoryStore = (mongoClient: MongoClient, userId: string): ChatHistoryStore => ({
	list: () => getUserChatHistories(mongoClient, userId),
	get: (chatId) => getUserChatHistoryById(mongoClient, userId, chatId),
	save: (chat) => saveUserChatHistory(mongoClient, userId, chat),
	delete: async (chatId) => {
		await deleteUserChatHistory(mongoClient, userId, chatId);
		await deleteUserChatImages(mongoClient, userId, chatId);
		await deleteUserChatArchives(mongoClient, userId, chatId);
	},
	getImages: (chatId, imageIds) => getUserChatImages(mongoClient, userId, chatId, imageIds),
	saveImages: async (chatId, images) => {
		if (Object.keys(images).length > 0) {
			await saveUserChatImages(mongoClient, userId, chatId, images);
		}
	},
	getArchives: async (chatIds) => {
		if (chatIds.length === 0) {
			return {};
		}
		const archives = await getUserChatArchives(mongoClient, userId);
		return Object.fromEntries(chatIds.flatMap((chatId) => (archives[chatId] ? [[chatId, archives[chatId]]] : [])));
	},
	archive: (chatId, segment) => saveUserChatArchive(mongoClient, userId, chatId, segment),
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

/** One anonymous chat's archive, in a hash (when it was compressed → archived segment as JSON). */
export const anonymousChatArchiveKey = (sessionId: string, chatId: string) =>
	`anonymous-chat-archives:${sessionId}:${chatId}`;

/** Parses a chat's archive hash, skipping unreadable segments, oldest first. */
const parseArchive = (fields: Record<string, string>): ArchivedChatSegment[] =>
	Object.values(fields)
		.flatMap((value) => {
			try {
				const segment = JSON.parse(value) as ArchivedChatSegment;
				return segment && typeof segment.compressedAt === "string" && Array.isArray(segment.messages)
					? [segment]
					: [];
			} catch {
				return [];
			}
		})
		.sort((a, b) => a.compressedAt.localeCompare(b.compressedAt));

/**
 * An anonymous session's chats, kept in one Redis hash (chat id → chat), and each chat's images and archive in hashes
 * of their own. They all expire `ttlSeconds` after the session last listed or saved its chats.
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
				// Expiring a chat that has no images or archive does nothing.
				await Promise.all(
					stored.flatMap((entry) => [
						redisClient.expire(anonymousChatImagesKey(sessionId, entry.chat.id), ttlSeconds),
						redisClient.expire(anonymousChatArchiveKey(sessionId, entry.chat.id), ttlSeconds),
					]),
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
			await redisClient.delete(anonymousChatArchiveKey(sessionId, chatId));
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
		getArchives: async (chatIds) => {
			const archives = await Promise.all(
				chatIds.map(
					async (chatId): Promise<[string, ArchivedChatSegment[]]> => [
						chatId,
						parseArchive(await redisClient.hashGetAll(anonymousChatArchiveKey(sessionId, chatId))),
					],
				),
			);
			return Object.fromEntries(archives.filter(([, segments]) => segments.length > 0));
		},
		archive: (chatId, segment) =>
			redisClient.hashSetWithExpiry(
				anonymousChatArchiveKey(sessionId, chatId),
				segment.compressedAt,
				JSON.stringify(segment),
				ttlSeconds,
			),
	};
};

/**
 * Moves every chat of an anonymous session into a user's account, oldest first, so they follow the user's existing
 * chats, along with their images and archives. The session's chats are taken out of Redis atomically, so concurrent calls cannot
 * move them twice. If saving fails, the chats not yet moved are put back so a later call can retry, and the error is
 * rethrown. A chat's images and archive are only deleted from Redis once the chat has been moved.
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
		const archiveKey = anonymousChatArchiveKey(sessionId, chat.id);
		try {
			await userStore.saveImages(chat.id, await clients.redisClient.hashGetAll(imagesKey));
			for (const segment of parseArchive(await clients.redisClient.hashGetAll(archiveKey))) {
				await userStore.archive(chat.id, segment);
			}
			await userStore.save(chat);
		} catch (error) {
			for (const entry of stored.slice(moved)) {
				await clients.redisClient.hashSetWithExpiry(key, entry.chat.id, JSON.stringify(entry), ttlSeconds);
				await clients.redisClient.expire(anonymousChatImagesKey(sessionId, entry.chat.id), ttlSeconds);
				await clients.redisClient.expire(anonymousChatArchiveKey(sessionId, entry.chat.id), ttlSeconds);
			}
			throw error;
		}
		await clients.redisClient.delete(imagesKey);
		await clients.redisClient.delete(archiveKey);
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
