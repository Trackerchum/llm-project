import { OllamaClient, OllamaChatOptions } from "./OllamaClient";
import { mcpToOllamaTools } from "./mcpToOllamaTools";

export { OllamaClient, mcpToOllamaTools, type OllamaChatOptions };
export type {
	OllamaChatMessage,
	OllamaChatSuccess,
	OllamaError,
	OllamaGenerateResult,
	OllamaListModelsResult,
	OllamaTool,
} from "./types";
