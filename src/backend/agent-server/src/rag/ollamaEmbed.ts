import { OllamaClient } from "../ollama";
import { Embed } from "./types";

/**
 * Some embedding models are trained with a task prefix on every input and work noticeably worse without it.
 * Returns the prefixes for `model`, or none.
 */
const taskPrefixes = (model: string): Record<"query" | "document", string> => {
	const name = model.toLowerCase();
	if (name.includes("nomic-embed")) {
		return { query: "search_query: ", document: "search_document: " };
	}
	if (name.includes("mxbai-embed")) {
		return { query: "Represent this sentence for searching relevant passages: ", document: "" };
	}
	return { query: "", document: "" };
};

/** Embeds with an Ollama embedding model. Throws if Ollama fails (e.g. the model has not been pulled). */
const createOllamaEmbed = (ollama: Pick<OllamaClient, "embed">, model: string): Embed => {
	const prefixes = taskPrefixes(model);
	return async (texts, kind, signal) => {
		if (!texts.length) {
			return [];
		}
		const result = await ollama.embed(
			texts.map((text) => prefixes[kind] + text),
			model,
			signal,
		);
		if (result.ok === false) {
			throw new Error(`Embedding with ${model} failed: ${result.error} ${result.body ?? ""}`.trim());
		}
		return result.embeddings;
	};
};

export { createOllamaEmbed };
