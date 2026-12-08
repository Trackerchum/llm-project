import { AgentModelDetails } from "../contracts";
import { log, measure } from "../telemetry";
import { OllamaClient, OllamaModelOptions } from "../ollama";
import { AgentError } from "./AgentError";

type OllamaOps = Pick<OllamaClient, "listModels" | "showModel" | "generate">;

/**
 * Whether a model can generate text, so it can be chatted with. A model whose capabilities Ollama did not report
 * (an older Ollama, or /api/show failed) is assumed to.
 */
const canChat = (model: AgentModelDetails): boolean =>
	model.capabilities === undefined || model.capabilities.includes("completion");

/**
 * The installed models that can chat, and what Ollama knows about each. The extra details come from one /api/show
 * call per model; if one fails the model is still listed, just with fewer details.
 */
const listModels = async (ollama: OllamaOps): Promise<AgentModelDetails[]> => {
	const result = await measure("Ollama list models", () => ollama.listModels());
	if (result.ok === false) {
		throw new AgentError(result.status ?? 502, result.error, { body: result.body, cause: result.cause });
	}

	const models = await Promise.all(
		result.models.map(async (model): Promise<AgentModelDetails> => {
			const shown = await ollama.showModel(model.name);
			if (shown.ok === false) {
				log.warn("Could not get model details from Ollama", { model: model.name, reason: shown.error });
				return model;
			}
			return { ...model, ...shown.info };
		}),
	);
	return models.filter(canChat);
};

/**
 * Whether a model can read images (Ollama's "vision" capability). If Ollama does not say what the model can do, it
 * is assumed to: Ollama then reports the error itself.
 */
const canReadImages = async (ollama: Pick<OllamaOps, "showModel">, model: string): Promise<boolean> => {
	const shown = await measure("Ollama show model", () => ollama.showModel(model));
	if (shown.ok === false || shown.info.capabilities === undefined) {
		return true;
	}
	return shown.info.capabilities.includes("vision");
};

/**
 * `modelOptions` should match the ones chat requests use: a different `num_ctx` makes Ollama unload and reload the
 * model, which for a large model can take minutes.
 */
const generateText = async (
	ollama: OllamaOps,
	model: string,
	prompt: string,
	modelOptions?: OllamaModelOptions,
): Promise<string> => {
	const result = await measure("Ollama generate", () => ollama.generate(prompt, model, modelOptions));
	if (result.ok === false) {
		throw new AgentError(result.status ?? 502, result.error, { body: result.body, cause: result.cause });
	}
	return result.response;
};

const buildTitlePrompt = (prompt: string) =>
	"Summarise the content of the question or statement below into a title. " +
	"The title must be no longer than five words, only return those five words.\n\n" +
	`"${prompt}"`;

/** Names a chat after its first prompt. `modelOptions` as for generateText. */
const generateTitle = async (
	ollama: OllamaOps,
	model: string,
	prompt: string,
	modelOptions?: OllamaModelOptions,
): Promise<string> => {
	const result = await measure("Ollama generate chat name", () =>
		ollama.generate(buildTitlePrompt(prompt), model, modelOptions),
	);
	if (result.ok === false) {
		throw new AgentError(result.status ?? 502, result.error, { body: result.body, cause: result.cause });
	}
	return result.response.trim();
};

export { listModels, canReadImages, generateText, generateTitle, buildTitlePrompt, type OllamaOps };
