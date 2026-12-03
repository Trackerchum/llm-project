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

export {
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
