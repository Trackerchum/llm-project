import { MongoClient } from "../../../clients/mongoClient";
import { UUID } from "crypto";
import { UserChatHistoryDocument } from "../../../types/db/mongo/chatHistory";

export const deleteUserChatHistory = async (mongoClient: MongoClient, userId: string, chatId: string) => {
	await mongoClient.updateOne<UserChatHistoryDocument>(
		mongoClient.getChatHistoryCollectionName(),
		{ _id: userId },
		// Entry ids are UUIDs; chatId comes from the request path, so a non-UUID simply matches nothing.
		{ $pull: { histories: { id: chatId as UUID } } },
	);
};
