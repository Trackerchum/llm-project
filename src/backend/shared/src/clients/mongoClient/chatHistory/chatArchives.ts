import { MongoClient } from "../../../clients/mongoClient";
import { ArchivedChatSegment, ChatArchiveDocument } from "../../../types/db/mongo/chatHistory";

const documentId = (userId: string, chatId: string, compressedAt: string) => `${userId}/${chatId}/${compressedAt}`;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** An anchored prefix of `_id`, so MongoDB can use the _id index. */
const idPrefix = (prefix: string) => ({ $regex: `^${escapeRegExp(prefix)}` });

/** Adds an archived segment to a user's chat. Saving the same segment again changes nothing. */
export const saveUserChatArchive = async (
	mongoClient: MongoClient,
	userId: string,
	chatId: string,
	segment: ArchivedChatSegment,
) => {
	await mongoClient.updateOne<ChatArchiveDocument>(
		mongoClient.getChatArchiveCollectionName(),
		{ _id: documentId(userId, chatId, segment.compressedAt) },
		{ $setOnInsert: { userId, chatId, ...segment } },
		{ upsert: true },
	);
};

/** Every archived segment of a user's chats, by chat id, oldest first. */
export const getUserChatArchives = async (
	mongoClient: MongoClient,
	userId: string,
): Promise<Record<string, ArchivedChatSegment[]>> => {
	const documents = await mongoClient.find<ChatArchiveDocument>(mongoClient.getChatArchiveCollectionName(), {
		_id: idPrefix(`${userId}/`),
	});
	const archives: Record<string, ArchivedChatSegment[]> = {};
	for (const { compressedAt, summary, messages, chatId } of documents) {
		(archives[chatId] ??= []).push({ compressedAt, summary, messages });
	}
	Object.values(archives).forEach((segments) =>
		segments.sort((a, b) => a.compressedAt.localeCompare(b.compressedAt)),
	);
	return archives;
};

/** Deletes every archived segment of a user's chat. */
export const deleteUserChatArchives = async (mongoClient: MongoClient, userId: string, chatId: string) => {
	await mongoClient.deleteMany<ChatArchiveDocument>(mongoClient.getChatArchiveCollectionName(), {
		_id: idPrefix(documentId(userId, chatId, "")),
	});
};
