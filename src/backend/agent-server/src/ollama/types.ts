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
		/** How many tokens the prompt took up: the messages, tool definitions and chat template. */
		prompt_eval_count?: number;
		/** How many tokens the reply took up. */
		eval_count?: number;
	};
};

type OllamaError = {
	ok: false;
	error: string;
	body: string;
	statusCode: number;
};

type OllamaFailure = {
	ok: false;
	error: string;
	status?: number;
	body?: string;
	cause?: { message: string; code?: unknown };
};

/** One installed model, as /api/tags reports it. */
type OllamaModelSummary = {
	name: string;
	sizeBytes?: number;
	parameterSize?: string;
	quantization?: string;
	family?: string;
};

type OllamaListModelsResult = { ok: true; models: OllamaModelSummary[] } | OllamaFailure;

/** The parts of /api/show the agent uses. */
type OllamaModelInfo = {
	parameterCount?: number;
	contextLength?: number;
	capabilities?: string[];
};

type OllamaShowModelResult = { ok: true; info: OllamaModelInfo } | OllamaFailure;

type OllamaGenerateResult = { ok: true; response: string } | OllamaFailure;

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
	type OllamaModelSummary,
	type OllamaListModelsResult,
	type OllamaModelInfo,
	type OllamaShowModelResult,
	type OllamaGenerateResult,
};
