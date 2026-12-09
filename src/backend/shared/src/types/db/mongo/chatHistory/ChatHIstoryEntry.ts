import { UUID } from "crypto";
import { Message } from "../../../mcp/message";

/** How much of the model's context window a chat fills, as the agent reported it after the chat's last reply. */
interface ChatContextUsage {
	/** The model it was measured with. */
	model: string;
	/** The tokens the chat takes up. */
	tokens: number;
	/** How many of the chat's messages `tokens` covers (from the start). */
	messages: number;
	/** The model's context window, in tokens. */
	contextWindow: number;
	/** The share of the context window at which the chat is compressed before the model answers. */
	compressAt: number;
	/** True if `tokens` is an estimate rather than the model's own count. */
	estimated: boolean;
}

interface ChatHistoryEntry {
	id: UUID;
	name: string;
	messages: Message[];
	/** Sent back to the agent with the next message, so it can tell how full the chat is from the model's count. */
	contextUsage?: ChatContextUsage;
	/** Legacy: older chats stored the tool list they were run with. No longer written. */
	tools?: unknown[];
}

export { type ChatContextUsage, type ChatHistoryEntry };
