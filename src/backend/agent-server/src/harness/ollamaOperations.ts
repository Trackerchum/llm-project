import { AgentModelDetails } from "../contracts";
import { logger } from "../logging";
import { OllamaClient } from "../ollama";
import { AgentError } from "./AgentError";

type OllamaOps = Pick<OllamaClient, "listModels" | "showModel" | "generate">;

/**
 * The installed models and what Ollama knows about each. The extra details come from one /api/show call per model;
 * if one fails the model is still listed, just with fewer details.
 */
const listModels = async (ollama: OllamaOps): Promise<AgentModelDetails[]> => {
	const result = await logger("Ollama list models", () => ollama.listModels());
	if (result.ok === false) {
		throw new AgentError(result.status ?? 502, result.error, { body: result.body, cause: result.cause });
	}

	return Promise.all(
		result.models.map(async (model): Promise<AgentModelDetails> => {
			const shown = await ollama.showModel(model.name);
			if (shown.ok === false) {
				console.warn(`Could not get details of model ${model.name} from Ollama: ${shown.error}`);
				return model;
			}
			return { ...model, ...shown.info };
		}),
	);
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
