import { UUID } from "crypto";
import { Message } from "../../../mcp/message";
import { OllamaTool } from "../../../ollama";

interface ChatHistoryEntry {
	id: UUID;
	name: string;
	messages: Message[];
	/** Legacy: older chats stored the tool list they were run with. No longer written. */
	tools?: OllamaTool[];
}

export { type ChatHistoryEntry };
