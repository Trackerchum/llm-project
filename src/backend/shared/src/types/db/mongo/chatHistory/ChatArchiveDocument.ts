import { Message } from "../../../mcp/message";

/**
 * The messages of a chat that were replaced by a summary when the chat filled the model's context window. The chat
 * itself goes on from the system prompt and the summary; its earlier messages are kept here so the whole
 * conversation can still be shown.
 */
interface ArchivedChatSegment {
	/** When the chat was compressed (ISO 8601). Segments of a chat are in this order. */
	compressedAt: string;
	/** The summary that replaced the messages. */
	summary: string;
	/** The chat's messages as they were saved before it was compressed, system prompt (and any earlier summary) included. */
	messages: Message[];
}

/**
 * One archived segment of a signed-in user's chat. Kept in a collection of its own rather than in the chat, since a
 * user's chats all share one document and MongoDB documents are limited to 16 MB.
 */
interface ChatArchiveDocument extends ArchivedChatSegment {
	/** `<userId>/<chatId>/<compressedAt>`, so a user's or a chat's segments can be found by prefix on the index. */
	_id: string;
	userId: string;
	chatId: string;
}

export { type ArchivedChatSegment, type ChatArchiveDocument };
