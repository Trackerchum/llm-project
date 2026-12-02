import { UUID } from "crypto";
import { Message } from "../../../mcp/message";

interface ChatHistoryEntry {
	id: UUID;
	name: string;
	messages: Message[];
	/** Legacy: older chats stored the tool list they were run with. No longer written. */
	tools?: unknown[];
}

export { type ChatHistoryEntry };
