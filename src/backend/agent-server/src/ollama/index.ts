import { OllamaClient } from "./OllamaClient";
import { mcpToOllamaTools } from "./mcpToOllamaTools";

export { OllamaClient, mcpToOllamaTools };
export type {
	OllamaChatMessage,
	OllamaChatSuccess,
	OllamaError,
	OllamaGenerateResult,
	OllamaListModelsResult,
	OllamaTool,
} from "./types";
