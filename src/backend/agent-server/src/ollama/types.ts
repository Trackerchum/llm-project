import { Message, ToolCall } from "../contracts";

type OllamaTool = {
	type: "function";
	function: {
		name: string;
		description?: string;
		parameters?: Record<string, unknown>;
	};
};

type OllamaChatMessage = {
	role: Message["role"];
	content?: string;
	tool_calls?: ToolCall[];
};

type OllamaChatSuccess = {
	ok: true;
	response: {
		model: string;
		created_at: string;
		message: OllamaChatMessage;
	};
};

type OllamaError = {
	ok: false;
	error: string;
	body: string;
	statusCode: number;
};

type OllamaListModelsResult =
	| { ok: true; models: string[] }
	| { ok: false; error: string; status?: number; body?: string; cause?: { message: string; code?: unknown } };

type OllamaGenerateResult =
	| { ok: true; response: string }
	| { ok: false; error: string; status?: number; body?: string; cause?: { message: string; code?: unknown } };

type OllamaEmbedResult =
	| { ok: true; embeddings: number[][] }
	| { ok: false; error: string; status?: number; body?: string; cause?: { message: string; code?: unknown } };

/** Model parameters passed as `options` (see Ollama's Modelfile parameters). */
type OllamaModelOptions = {
	/** Context window in tokens. Ollama silently drops whatever does not fit. */
	num_ctx?: number;
	temperature?: number;
};

export {
	type OllamaEmbedResult,
	type OllamaModelOptions,
	type OllamaTool,
	type OllamaChatMessage,
	type OllamaChatSuccess,
	type OllamaError,
	type OllamaListModelsResult,
	type OllamaGenerateResult,
};
