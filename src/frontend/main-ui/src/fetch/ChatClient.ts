import { ContextUsage } from "../types/chat";
import { Client } from "./Client";
import { FetcherResponse } from "./fetcher";
import { readServerSentEvents } from "./readServerSentEvents";

type SubmitPromptPayload = {
	/** May be empty if there are images. */
	prompt: string;
	chatId: string;
	model: string;
	/** Base64-encoded JPEG or PNG images (no `data:` prefix), at most 4. */
	images?: string[];
};

export type StreamPromptHandlers = {
	/** More text of the answer. */
	onDelta: (content: string) => void;
	/** The text received so far was not the answer after all (the model is calling a tool). Throw it away. */
	onDiscard: () => void;
	/** The model is calling a tool. */
	onToolCall?: (name: string) => void;
	/** The agent is searching the web before answering. */
	onWebSearch?: (queries: string[]) => void;
	/** The web search finished; `sources` are the pages the answer will be based on (none if it found nothing). */
	onWebSearchResult?: (sources: Array<{ title: string; url: string }>) => void;
	/** A new chat has been named, usually before the answer is complete. The final result carries the name too. */
	onName?: (name: string) => void;
	/**
	 * The chat has filled the model's context window: its earlier messages are being summarised ("started"), have
	 * been ("finished", the result then carries `compression`), or could not be ("failed", the answer goes ahead with
	 * the whole chat, and the model may not see its start).
	 */
	onContextCompression?: (phase: "started" | "finished" | "failed") => void;
};

export type StreamPromptResult =
	| { ok: true; data: SubmitPromptResponse }
	/** `signedOut`: as for `FetcherResponse`, the session expired and the user has already been told. */
	| { ok: false; error: string; signedOut?: boolean };

/** Server errors arrive as `{ ok: false, error }` JSON; turn anything into a readable message. */
const toErrorMessage = (error: unknown): string => {
	if (typeof error === "string") {
		return error;
	}
	if (error && typeof error === "object") {
		const { error: message } = error as { error?: unknown };
		if (typeof message === "string") {
			return message;
		}
		if (error instanceof Error) {
			return error.message;
		}
	}
	return String(error);
};

export type SavedMessage = {
	role: "system" | "user" | "assistant" | "tool";
	content: string;
	/** Images attached to a user message, fetched with `getChatImage`. */
	imageIds?: string[];
	tool_name?: string;
	tool_calls?: unknown[];
};

/** When a chat filled the model's context window and its messages so far were replaced by a summary. */
export type ChatCompression = {
	/** ISO 8601. */
	compressedAt: string;
	summary: string;
};

export type SavedChat = {
	id: string;
	name: string;
	/** What the model goes on from: since the chat was last compressed, the system prompt and the summary first. */
	messages: SavedMessage[];
	/** The messages each compression replaced, oldest first. Missing if the chat was never compressed. */
	archived?: Array<ChatCompression & { messages: SavedMessage[] }>;
	/** How full the context window was after the chat's last reply. Missing for chats answered before it was kept. */
	contextUsage?: ContextUsage;
	tools?: unknown[];
};

export type ChatHistoriesResponse = {
	ok: true;
	/** True when nobody is signed in: the chats belong to this browser session and are only kept for a while. */
	anonymous: boolean;
	/** Only set for a signed-in user. */
	userId?: string;
	chatHistories: SavedChat[];
};

export type SubmitPromptResponse = {
	response: string;
	chatId: string;
	name: string;
	/** Set when the chat was compressed before this answer: the marker goes before the message answered. */
	compression?: ChatCompression;
	/** How full the context window is now, answer included. */
	contextUsage?: ContextUsage;
};

export type DeleteChatHistoryResponse = {
	ok: true;
	chatId: string;
};

/** What Ollama reports about an installed model. Every field but `name` may be missing. */
export type ModelDetails = {
	name: string;
	/** Rounded, e.g. "8.0B". */
	parameterSize?: string;
	parameterCount?: number;
	/** e.g. "Q4_K_M". */
	quantization?: string;
	family?: string;
	/** Size of the model files, in bytes. */
	sizeBytes?: number;
	/** In tokens. */
	contextLength?: number;
	/** As Ollama names them: "completion", "tools", "vision", "thinking", "embedding", ... */
	capabilities?: string[];
};

export type AvailableModelsResponse = {
	ok: true;
	models: string[];
	/** Same order as `models`. Missing from older servers. */
	details?: ModelDetails[];
};

export class ChatClient {
	private chatClient: Client;
	private chatHistoryClient: Client;
	private generateClient: Client;

	constructor() {
		this.chatClient = new Client("/api/chat");
		this.chatHistoryClient = new Client("/api/chatHistory");
		this.generateClient = new Client("/api/generate");
	}

	getChatHistories = async (options: RequestInit = {}) => {
		return this.chatHistoryClient.get<ChatHistoriesResponse>("/histories", options);
	};

	submitPrompt = async (payload: SubmitPromptPayload, options: RequestInit = {}) => {
		return this.chatClient.post<SubmitPromptResponse>("", payload, options);
	};

	/**
	 * Like `submitPrompt`, but the answer is streamed to `handlers` as it is generated. Resolves once the answer is
	 * complete (and saved) or the request fails. Never rejects, except when aborted through `options.signal`.
	 */
	streamPrompt = async (
		payload: SubmitPromptPayload,
		handlers: StreamPromptHandlers,
		options: RequestInit = {},
	): Promise<StreamPromptResult> => {
		let response: FetcherResponse<ReadableStream<Uint8Array> | unknown>;
		try {
			response = await this.chatClient.post<ReadableStream<Uint8Array> | unknown>("/stream", payload, {
				...options,
				headers: { ...(options.headers || {}), Accept: "text/event-stream" },
			});
		} catch (error) {
			if (options.signal?.aborted) {
				throw error;
			}
			return { ok: false, error: String(error) };
		}

		if (response.isError) {
			return { ok: false, error: toErrorMessage(response.error), signedOut: response.signedOut };
		}
		if (!(response.data instanceof ReadableStream)) {
			return { ok: false, error: "The server did not stream a response." };
		}

		let result: StreamPromptResult | undefined;
		try {
			await readServerSentEvents(response.data, ({ event, data }) => {
				const payload = JSON.parse(data);
				switch (event) {
					case "delta":
						handlers.onDelta(payload.content);
						break;
					case "discard":
						handlers.onDiscard();
						break;
					case "tool_call":
						handlers.onToolCall?.(payload.name);
						break;
					case "web_search":
						handlers.onWebSearch?.(payload.queries);
						break;
					case "web_search_result":
						handlers.onWebSearchResult?.(payload.sources);
						break;
					case "name":
						handlers.onName?.(payload.name);
						break;
					case "context_compression":
						handlers.onContextCompression?.(payload.phase);
						break;
					case "done":
						result = { ok: true, data: payload as SubmitPromptResponse };
						break;
					case "error":
						result = { ok: false, error: toErrorMessage(payload) };
						break;
				}
			});
		} catch (error) {
			if (options.signal?.aborted) {
				throw error;
			}
			return { ok: false, error: `The response stream broke off: ${error}` };
		}

		return result ?? { ok: false, error: "The response stream ended before the answer was complete." };
	};

	deleteChatHistory = async (chatId: string, options: RequestInit = {}) => {
		return this.chatHistoryClient.delete<DeleteChatHistoryResponse>(`/${encodeURIComponent(chatId)}`, options);
	};

	/** An image attached to a message of a saved chat. */
	getChatImage = async (chatId: string, imageId: string, options: RequestInit = {}) => {
		return this.chatHistoryClient.get<Blob>(
			`/${encodeURIComponent(chatId)}/images/${encodeURIComponent(imageId)}`,
			options,
		);
	};

	getAvailableModels = async (options: RequestInit = {}) => {
		return this.generateClient.get<AvailableModelsResponse>("/models", options);
	};
}
