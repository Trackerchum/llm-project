/**
 * An image attached to a message: one just sent, still held by the page (`url`, a data URL), or one saved with the
 * chat, fetched from the server by id.
 */
type MessageImage = { kind: "local"; url: string } | { kind: "saved"; imageId: string };

interface Message {
	host: "user" | "assistant";
	text: string;
	images?: MessageImage[];
}

export { type Message, type MessageImage };
