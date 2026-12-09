/** How much of the model's context window a chat fills, as of its last reply. */
interface ContextUsage {
	/** The model it was measured with. */
	model: string;
	/** The tokens the chat takes up. */
	tokens: number;
	/** How many of the chat's saved messages `tokens` covers. */
	messages: number;
	/** The model's context window, in tokens. */
	contextWindow: number;
	/** The share of the context window (0 to 1) at which the chat's earlier messages are summarised. */
	compressAt: number;
	/** True if `tokens` is an estimate rather than the model's own count. */
	estimated: boolean;
}

export { type ContextUsage };
