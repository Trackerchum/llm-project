import { Message, ToolCall } from "../contracts";
import { readNdjson } from "./readNdjson";
import {
	OllamaChatMessage,
	OllamaChatSuccess,
	OllamaEmbedResult,
	OllamaError,
	OllamaGenerateResult,
	OllamaListModelsResult,
	OllamaModelInfo,
	OllamaModelOptions,
	OllamaModelSummary,
	OllamaShowModelResult,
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
	/** Sent with the last chunk. */
	prompt_eval_count?: number;
	/** Sent with the last chunk. */
	eval_count?: number;
};

/** fetch rejects with a TypeError whose `cause` holds the socket error (e.g. ECONNREFUSED). */
type ErrorLike = { message?: unknown; cause?: { message?: unknown; code?: unknown } };

const asErrorLike = (err: unknown): ErrorLike => (typeof err === "object" && err !== null ? (err as ErrorLike) : {});

const toMessage = (err: unknown): string => String(asErrorLike(err).message ?? err);

const toCause = (err: unknown): FailureCause => {
	const { cause } = asErrorLike(err);
	return { message: String(cause?.message ?? ""), code: cause?.code };
};

const asString = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim().length > 0 ? value : undefined;

const asPositiveNumber = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;

type OllamaTagsModel = {
	name?: unknown;
	size?: unknown;
	details?: { family?: unknown; families?: unknown; parameter_size?: unknown; quantization_level?: unknown };
};

/** Embedding models (BERT family, e.g. nomic-embed-text) cannot chat, so they are not listed as chat models. */
const isEmbeddingModel = (model: OllamaTagsModel | null | undefined): boolean =>
	/embed/i.test(asString(model?.name) ?? "") ||
	(Array.isArray(model?.details?.families) &&
		model.details.families.some((family) => typeof family === "string" && /bert/i.test(family)));

const toModelSummary = (model: OllamaTagsModel | null | undefined): OllamaModelSummary | undefined => {
	const name = asString(model?.name);
	if (!name) {
		return undefined;
	}
	return {
		name,
		sizeBytes: asPositiveNumber(model?.size),
		parameterSize: asString(model?.details?.parameter_size),
		quantization: asString(model?.details?.quantization_level),
		family: asString(model?.details?.family),
	};
};

type OllamaShowPayload = {
	model_info?: Record<string, unknown>;
	capabilities?: unknown;
};

/** Model facts are keyed by architecture in /api/show, e.g. "llama.context_length". */
const toModelInfo = (payload: OllamaShowPayload): OllamaModelInfo => {
	const modelInfo = payload.model_info ?? {};
	const architecture = asString(modelInfo["general.architecture"]);
	const capabilities = Array.isArray(payload.capabilities)
		? payload.capabilities.filter((capability): capability is string => typeof capability === "string")
		: undefined;
	return {
		parameterCount: asPositiveNumber(modelInfo["general.parameter_count"]),
		contextLength: architecture ? asPositiveNumber(modelInfo[`${architecture}.context_length`]) : undefined,
		capabilities,
	};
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
	let promptEvalCount: number | undefined;
	let evalCount: number | undefined;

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
		promptEvalCount = chunk.prompt_eval_count ?? promptEvalCount;
		evalCount = chunk.eval_count ?? evalCount;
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
			...(promptEvalCount !== undefined ? { prompt_eval_count: promptEvalCount } : {}),
			...(evalCount !== undefined ? { eval_count: evalCount } : {}),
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

	/**
	 * A single completion with no history. `options` are model parameters such as `num_ctx`: send the same ones as
	 * with chat requests, or Ollama reloads the model to change them.
	 */
	generate = async (prompt: string, model: string, options?: OllamaModelOptions): Promise<OllamaGenerateResult> => {
		try {
			const response = await fetch(new URL("/api/generate", this.endpoint).toString(), {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					model,
					prompt,
					stream: this.stream,
					...(options ? { options } : {}),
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

			const payload = (await response.json()) as { models?: OllamaTagsModel[] };
			const models = Array.isArray(payload.models)
				? payload.models
						.filter((model) => !isEmbeddingModel(model))
						.map(toModelSummary)
						.filter((model): model is OllamaModelSummary => model !== undefined)
				: [];

			return { ok: true, models };
		} catch (err) {
			return {
				ok: false,
				error: toMessage(err),
				cause: toCause(err),
			};
		}
	};

	/** Embeds each of `input` with an embedding model (e.g. nomic-embed-text). */
	embed = async (input: string[], model: string, signal?: AbortSignal): Promise<OllamaEmbedResult> => {
		try {
			const response = await fetch(new URL("/api/embed", this.endpoint).toString(), {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ model, input, truncate: true }),
				signal,
			});
			if (!response.ok) {
				return { ok: false, error: "ollama_error", status: response.status, body: await response.text() };
			}
			const payload = (await response.json()) as { embeddings?: number[][] };
			if (!Array.isArray(payload.embeddings) || payload.embeddings.length !== input.length) {
				return { ok: false, error: "Ollama returned the wrong number of embeddings." };
			}
			return { ok: true, embeddings: payload.embeddings };
		} catch (err) {
			return { ok: false, error: toMessage(err), cause: toCause(err) };
		}
	};

	/** Details of one installed model: its exact size, context length and capabilities. */
	showModel = async (model: string): Promise<OllamaShowModelResult> => {
		try {
			const response = await fetch(new URL("/api/show", this.endpoint).toString(), {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ model }),
			});

			if (!response.ok) {
				return {
					ok: false,
					error: "ollama_error",
					status: response.status,
					body: await response.text(),
				};
			}

			return { ok: true, info: toModelInfo((await response.json()) as OllamaShowPayload) };
		} catch (err) {
			return {
				ok: false,
				error: toMessage(err),
				cause: toCause(err),
			};
		}
	};

	/**
	 * Asks the model for its next message. With `options.onDelta` the reply is streamed from Ollama and `onDelta` is
	 * called with each piece of text as it arrives; the result is the same as without it.
	 *
	 * `format` constrains the reply to JSON (`"json"` or a JSON schema); `options` are model parameters such as
	 * `num_ctx` or `temperature`.
	 */
	chat = async (
		chat: { messages: Message[]; tools?: OllamaTool[]; format?: "json" | object; options?: OllamaModelOptions },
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
