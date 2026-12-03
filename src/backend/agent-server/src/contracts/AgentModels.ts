import { AgentErrorResponse } from "./AgentErrorResponse";

/**
 * What Ollama reports about an installed model. Ollama does not always report everything (older versions, unusual
 * models), so every field but `name` may be missing.
 */
type AgentModelDetails = {
	name: string;
	/** Rounded, as Ollama shows it, e.g. "8.0B". */
	parameterSize?: string;
	/** Exact number of parameters, e.g. 8030261248. */
	parameterCount?: number;
	/** e.g. "Q4_K_M". */
	quantization?: string;
	/** Model family, e.g. "llama". */
	family?: string;
	/** Size of the model files on disk, in bytes. */
	sizeBytes?: number;
	/** The longest context (prompt plus reply) the model was trained for, in tokens. */
	contextLength?: number;
	/** What the model can do, as Ollama names it: "completion", "tools", "vision", "thinking", "embedding", ... */
	capabilities?: string[];
};

/** GET /agent/models. `models` is the names alone, in the same order as `details`. */
type AgentModelsResponse = { ok: true; models: string[]; details: AgentModelDetails[] } | AgentErrorResponse;

export { type AgentModelDetails, type AgentModelsResponse };
