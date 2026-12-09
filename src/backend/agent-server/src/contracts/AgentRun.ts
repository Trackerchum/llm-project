import { AgentErrorResponse } from "./AgentErrorResponse";
import { McpServerConfig } from "./McpServerConfig";
import { Message } from "./Message";

/** POST /agent/run (and POST /agent/run/stream, see AgentRunStream) */
type AgentRunRequest = {
	model: string;
	/**
	 * The conversation so far, ending with the user message to answer. If it does not start with a system message
	 * the agent prepends its own system prompt.
	 */
	messages: Message[];
	/** MCP servers whose tools the model may call. Omit or leave empty to run without tools. */
	mcpServers?: McpServerConfig[];
	/**
	 * Whether the agent searches the web before answering (see WebSearchMode). Defaults to "auto". Has no effect if
	 * the agent has no search engine configured.
	 */
	webSearch?: WebSearchMode;
	/**
	 * The `contextUsage` the previous run reported for this conversation. The agent then measures the conversation
	 * from the model's own count of it rather than an estimate, when deciding whether to compress it. Ignored if it
	 * was measured with another model.
	 */
	contextUsage?: ContextUsage;
};

/**
 * - "auto": the model decides from the conversation whether the latest message needs a web search.
 * - "always": search for every message.
 * - "off": never search.
 */
type WebSearchMode = "auto" | "always" | "off";

type AgentRunSuccess = {
	ok: true;
	/** The final assistant answer. */
	response: string;
	/**
	 * The full updated transcript: the request messages (plus the system prompt if the agent added it) followed by
	 * everything the run produced (assistant tool calls, tool results, recovery prompts, the final answer).
	 * The caller is expected to persist this. Web search results are not part of it: they are only shown to the
	 * model for this run, and the sources used are listed at the end of the answer.
	 */
	messages: Message[];
	/**
	 * Set when the conversation was about to fill the model's context window, so the agent summarised it before
	 * answering. `messages` then holds only the system prompt, a system message with the summary, the message answered
	 * and what the run added: the caller should keep the messages it sent, as the earlier part of the conversation.
	 */
	compression?: ContextCompression;
	/**
	 * How much of the model's context window the conversation fills now, answer included. Set when the agent knows the
	 * model's context window.
	 */
	contextUsage?: ContextUsage;
};

/** How much of a model's context window a conversation fills. */
type ContextUsage = {
	/** The model it was measured with. */
	model: string;
	/** The tokens the conversation takes up. */
	tokens: number;
	/** How many messages of the transcript `tokens` covers (from the start). */
	messages: number;
	/** The model's context window, in tokens. */
	contextWindow: number;
	/** The share of the context window at which the conversation is compressed before the model answers. */
	compressAt: number;
	/**
	 * True if `tokens` is an estimate from the length of the messages, because the model did not report its count.
	 * Otherwise it is the model's count for the run's last request, plus the answer.
	 */
	estimated: boolean;
};

/** How the conversation was compressed to fit the context window. */
type ContextCompression = {
	/** The summary that replaced the earlier messages. */
	summary: string;
	/** How many messages it replaced: those between the system prompt and the message answered. */
	compressedMessages: number;
};

type AgentRunResponse = AgentRunSuccess | AgentErrorResponse;

export {
	type AgentRunRequest,
	type AgentRunSuccess,
	type AgentRunResponse,
	type ContextCompression,
	type ContextUsage,
	type WebSearchMode,
};
