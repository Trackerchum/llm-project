import { ContextUsage } from "./ContextUsage";
import { Message } from "./Message";

interface ChatHistory {
	id: string;
	name: string;
	messages: Array<Message>;
	/** Missing for a new chat, and for chats last answered before usage was reported. */
	contextUsage?: ContextUsage;
}

export { type ChatHistory };
