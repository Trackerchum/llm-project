import { MongoClient } from "../../../clients/mongoClient";
import { ChatImageDocument } from "../../../types/db/mongo/chatHistory";

const documentId = (userId: string, chatId: string, imageId: string) => `${userId}/${chatId}/${imageId}`;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Saves images of a user's chat, keyed by image id. An image the chat already has is left as it is. */
export const saveUserChatImages = async (
	mongoClient: MongoClient,
	userId: string,
	chatId: string,
	images: Record<string, string>,
) => {
	await Promise.all(
		Object.entries(images).map(([imageId, data]) =>
			mongoClient.updateOne<ChatImageDocument>(
				mongoClient.getChatImageCollectionName(),
				{ _id: documentId(userId, chatId, imageId) },
				{ $setOnInsert: { userId, chatId, imageId, data } },
				{ upsert: true },
			),
		),
	);
};

/** The images of a user's chat with these ids (base64, by id). Ids the chat has no image for are left out. */
export const getUserChatImages = async (
	mongoClient: MongoClient,
	userId: string,
	chatId: string,
	imageIds: string[],
): Promise<Record<string, string>> => {
	if (imageIds.length === 0) {
		return {};
	}
	const documents = await mongoClient.find<ChatImageDocument>(mongoClient.getChatImageCollectionName(), {
		_id: { $in: imageIds.map((imageId) => documentId(userId, chatId, imageId)) },
	});
	return Object.fromEntries(documents.map((document) => [document.imageId, document.data]));
};

/** Deletes every image of a user's chat. */
export const deleteUserChatImages = async (mongoClient: MongoClient, userId: string, chatId: string) => {
	await mongoClient.deleteMany<ChatImageDocument>(mongoClient.getChatImageCollectionName(), {
		// An anchored prefix, so MongoDB can use the _id index.
		_id: { $regex: `^${escapeRegExp(documentId(userId, chatId, ""))}` },
	});
};
