// Retrieval-augmented generation over the web: search, read the top pages, and pick the passages most relevant to a
// question. Knows nothing about the agent loop; the harness decides when to retrieve and how to use the result.
import { createWebRetriever, WebRetriever, WebRetrieverDeps, WebRetrieverOptions } from "./createWebRetriever";
import { createFetchPage, FetchPageOptions } from "./fetch/fetchPage";
import { createOllamaEmbed } from "./ollamaEmbed";
import { createDuckDuckGoSearch } from "./search/duckDuckGo";
import { createSearxngSearch } from "./search/searxng";
import { withFallback } from "./search/withFallback";

export {
	createWebRetriever,
	createFetchPage,
	createOllamaEmbed,
	createDuckDuckGoSearch,
	createSearxngSearch,
	withFallback,
	type WebRetriever,
	type WebRetrieverDeps,
	type WebRetrieverOptions,
	type FetchPageOptions,
};
export type { Embed, FetchPage, Passage, RetrievedContext, SearchProvider, SearchResult, Source } from "./types";
