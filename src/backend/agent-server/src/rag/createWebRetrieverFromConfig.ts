import { Config } from "../config";
import { OllamaClient } from "../ollama";
import { createWebRetriever, WebRetriever } from "./createWebRetriever";
import { createFetchPage } from "./fetch/fetchPage";
import { createOllamaEmbed } from "./ollamaEmbed";
import { createDuckDuckGoSearch } from "./search/duckDuckGo";
import { createSearxngSearch } from "./search/searxng";
import { withFallback } from "./search/withFallback";
import { SearchProvider } from "./types";

/** Builds the web retriever the environment asks for, or undefined if web search is off. */
const createWebRetrieverFromConfig = (
	config: Pick<Config, "webSearchProvider" | "searxngBaseUrl" | "embeddingModel">,
	ollama: Pick<OllamaClient, "embed">,
): WebRetriever | undefined => {
	if (config.webSearchProvider === "off") {
		return undefined;
	}

	const providers: SearchProvider[] = [];
	if (config.webSearchProvider === "searxng" && config.searxngBaseUrl) {
		providers.push(createSearxngSearch(config.searxngBaseUrl));
	}
	providers.push(createDuckDuckGoSearch());

	return createWebRetriever({
		search: withFallback(providers),
		fetchPage: createFetchPage(),
		embed: config.embeddingModel ? createOllamaEmbed(ollama, config.embeddingModel) : undefined,
	});
};

export { createWebRetrieverFromConfig };
