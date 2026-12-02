import { logger } from "../logging";
import { OllamaClient } from "../ollama";
import { AgentError } from "./AgentError";

type OllamaOps = Pick<OllamaClient, "listModels" | "generate">;

const listModels = async (ollama: OllamaOps): Promise<string[]> => {
	const result = await logger("Ollama list models", () => ollama.listModels());
	if (result.ok === false) {
		throw new AgentError(result.status ?? 502, result.error, { body: result.body, cause: result.cause });
	}
	return result.models;
};

const generateText = async (ollama: OllamaOps, model: string, prompt: string): Promise<string> => {
	const result = await logger("Ollama generate", () => ollama.generate(prompt, model));
	if (result.ok === false) {
		throw new AgentError(result.status ?? 502, result.error, { body: result.body, cause: result.cause });
	}
	return result.response;
};

const buildTitlePrompt = (prompt: string) =>
	"Summarise the content of the question or statement below into a title. " +
	"The title must be no longer than five words, only return those five words.\n\n" +
	`"${prompt}"`;

const generateTitle = async (ollama: OllamaOps, model: string, prompt: string): Promise<string> => {
	const result = await logger("Ollama generate chat name", () => ollama.generate(buildTitlePrompt(prompt), model));
	if (result.ok === false) {
		throw new AgentError(result.status ?? 502, result.error, { body: result.body, cause: result.cause });
	}
	return result.response.trim();
};

export { listModels, generateText, generateTitle, buildTitlePrompt, type OllamaOps };
