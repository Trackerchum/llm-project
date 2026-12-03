import { Message, ToolCall } from "../contracts";
import { readNdjson } from "./readNdjson";
import {
	OllamaChatMessage,
	OllamaChatSuccess,
	OllamaError,
	OllamaGenerateResult,
	OllamaListModelsResult,
	OllamaTool,
} from "./types";

type FailureCause = { message: string; code?: unknown };

type OllamaChatOptions = {
	/** Stream the reply, calling this with each piece of text as it arrives. */
	onDelta?: (content: string) => void;
	signal?: AbortSignal;
};

/** One line of a streamed /api/chat response. */
type OllamaChatChunk = {
	model?: string;
	created_at?: string;
	message?: OllamaChatMessage;
	done?: boolean;
	error?: string;
};

/** fetch rejects with a TypeError whose `cause` holds the socket error (e.g. ECONNREFUSED). */
type ErrorLike = { message?: unknown; cause?: { message?: unknown; code?: unknown } };

const asErrorLike = (err: unknown): ErrorLike => (typeof err === "object" && err !== null ? (err as ErrorLike) : {});

const toMessage = (err: unknown): string => String(asErrorLike(err).message ?? err);

const toCause = (err: unknown): FailureCause => {
	const { cause } = asErrorLike(err);
	return { message: String(cause?.message ?? ""), code: cause?.code };
};

/** Reassembles a streamed /api/chat response into the shape of a non-streamed one. */
const readChatStream = async (
	body: ReadableStream<Uint8Array>,
	onDelta: (content: string) => void,
): Promise<OllamaChatSuccess | OllamaError> => {
	let model = "";
	let createdAt = "";
	let content = "";
	const toolCalls: ToolCall[] = [];
	let streamError: string | undefined;

	await readNdjson(body, (value) => {
		const chunk = value as OllamaChatChunk;
		if (chunk.error) {
			streamError = chunk.error;
			return;
		}
		model = chunk.model ?? model;
		createdAt ||= chunk.created_at ?? "";
		const piece = chunk.message?.content ?? "";
		if (piece) {
			content += piece;
			onDelta(piece);
		}
		toolCalls.push(...(chunk.message?.tool_calls ?? []));
	});

	if (streamError !== undefined) {
		return { ok: false, error: "ollama_error", statusCode: 502, body: streamError };
	}

	return {
		ok: true,
		response: {
			model,
			created_at: createdAt,
			message: { role: "assistant", content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) },
		},
	};
};

export class OllamaClient {
	private readonly endpoint: string;
	private readonly stream: boolean;

	constructor(endpoint: string) {
		this.endpoint = endpoint;
		this.stream = false;
	}

	generate = async (prompt: string, model: string): Promise<OllamaGenerateResult> => {
		try {
			const response = await fetch(new URL("/api/generate", this.endpoint).toString(), {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					model,
					prompt,
					stream: this.stream,
				}),
			});

			if (!response.ok) {
				return {
					ok: false,
					error: "ollama_error",
					status: response.status,
					body: await response.text(),
				};
			}

			const payload = (await response.json()) as { response?: string };
			return { ok: true, response: payload.response ?? "" };
		} catch (err) {
			return {
				ok: false,
				error: toMessage(err),
				cause: toCause(err),
			};
		}
	};

	listModels = async (): Promise<OllamaListModelsResult> => {
		try {
			const response = await fetch(new URL("/api/tags", this.endpoint).toString());

			if (!response.ok) {
				return {
					ok: false,
					error: "ollama_error",
					status: response.status,
					body: await response.text(),
				};
			}

			const payload = (await response.json()) as {
				models?: Array<{ name?: string }>;
			};
			const names = Array.isArray(payload.models)
				? payload.models
						.map((model) => model?.name)
						.filter((name): name is string => typeof name === "string" && name.trim().length > 0)
				: [];
			const canChat = await Promise.all(names.map((name) => this.canChat(name)));

			return { ok: true, models: names.filter((_, i) => canChat[i]) };
		} catch (err) {
			return {
				ok: false,
				error: toMessage(err),
				cause: toCause(err),
			};
		}
	};

	/**
	 * Whether a model can generate text, so it can be chatted with. Embedding-only models such as nomic-embed-text
	 * report only "embedding". If Ollama gives no answer (an older version, or the request fails), assume it can.
	 */
	private canChat = async (model: string): Promise<boolean> => {
		try {
			const response = await fetch(new URL("/api/show", this.endpoint).toString(), {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ model }),
			});
			if (!response.ok) {
				return true;
			}
			const { capabilities } = (await response.json()) as { capabilities?: unknown };
			return !Array.isArray(capabilities) || capabilities.includes("completion");
		} catch {
			return true;
		}
	};

	/**
	 * Asks the model for its next message. With `options.onDelta` the reply is streamed from Ollama and `onDelta` is
	 * called with each piece of text as it arrives; the result is the same as without it.
	 */
	chat = async (
		chat: { messages: Message[]; tools?: OllamaTool[] },
		model: string,
		options: OllamaChatOptions = {},
	): Promise<OllamaChatSuccess | OllamaError> => {
		const { onDelta, signal } = options;
		try {
			const response = await fetch(new URL("/api/chat", this.endpoint).toString(), {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					model,
					stream: onDelta !== undefined,
					...chat,
				}),
				signal,
			});
			if (!response.ok) {
				return {
					ok: false,
					error: "ollama_error",
					statusCode: response.status,
					body: await response.text(),
				};
			}

			if (onDelta === undefined || !response.body) {
				return {
					ok: true,
					response: await response.json(),
				};
			}

			return await readChatStream(response.body, onDelta);
		} catch (err) {
			// Network-level failures (e.g. ECONNREFUSED) have no HTTP status, so report a bad gateway.
			return {
				ok: false,
				error: toMessage(err),
				statusCode: 502,
				body: toCause(err).message,
			};
		}
	};
}

export { type OllamaChatOptions };
