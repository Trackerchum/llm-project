/**
 * One image attached to a message of a signed-in user's chat. Kept in a collection of its own rather than in the
 * chat, since a user's chats all share one document and MongoDB documents are limited to 16 MB.
 */
interface ChatImageDocument {
	/** `<userId>/<chatId>/<imageId>`, so a chat's images can be found by prefix on the primary key's index. */
	_id: string;
	userId: string;
	chatId: string;
	/** The id messages refer to the image by (a hash of its data). */
	imageId: string;
	/** The image, base64-encoded. */
	data: string;
}

export { type ChatImageDocument };
