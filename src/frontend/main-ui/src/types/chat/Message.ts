/**
 * An image attached to a message: one just sent, still held by the page (`url`, a data URL), or one saved with the
 * chat, fetched from the server by id.
 */
type MessageImage = { kind: "local"; url: string } | { kind: "saved"; imageId: string };

/** Something said in a chat, by the user or the assistant. */
interface ChatMessage {
	host: "user" | "assistant";
	text: string;
	images?: MessageImage[];
}

/**
 * Where a chat filled the model's context window and was compressed: the messages before it were replaced by
 * `summary` for the model. Shown as a marker between them and the messages after.
 */
interface CompressionMarker {
	host: "compression";
	summary: string;
	/** ISO 8601. */
	compressedAt: string;
}

type Message = ChatMessage | CompressionMarker;

export { type ChatMessage, type CompressionMarker, type Message, type MessageImage };
