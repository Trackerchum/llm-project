import { SearchProvider, SearchResult } from "../types";

const TIMEOUT_MS = 8000;

type SearxngResponse = {
	results?: Array<{ title?: unknown; url?: unknown; content?: unknown }>;
};

/** Is `url` an http(s) URL whose host looks like a public domain name (has a dot), rather than garbage? */
const hasPublicHostname = (url: string): boolean => {
	if (!/^https?:\/\/[^/]/i.test(url)) {
		return false;
	}
	try {
		return new URL(url).hostname.includes(".");
	} catch {
		return false;
	}
};

/**
 * Searches a SearXNG instance (a self-hosted metasearch engine) through its JSON API. The instance must allow the
 * `json` format (`search.formats` in its settings.yml).
 */
const createSearxngSearch = (baseUrl: string): SearchProvider => ({
	name: "searxng",
	search: async (query, { limit, signal }) => {
		const url = new URL("/search", baseUrl);
		url.searchParams.set("q", query);
		url.searchParams.set("format", "json");
		url.searchParams.set("safesearch", "1");

		const timeout = AbortSignal.timeout(TIMEOUT_MS);
		const response = await fetch(url, {
			headers: { Accept: "application/json" },
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
		});
		if (!response.ok) {
			throw new Error(`SearXNG returned HTTP ${response.status}`);
		}

		const payload = (await response.json()) as SearxngResponse;
		const results: SearchResult[] = [];
		for (const result of payload.results ?? []) {
			// Some engines return links without a real host (e.g. "http:///go/..." redirect paths): skip those.
			if (typeof result.url !== "string" || !hasPublicHostname(result.url)) {
				continue;
			}
			results.push({
				title: typeof result.title === "string" && result.title.trim() ? result.title.trim() : result.url,
				url: result.url,
				snippet: typeof result.content === "string" ? result.content.trim() : "",
			});
			if (results.length >= limit) {
				break;
			}
		}
		return results;
	},
});

export { createSearxngSearch };
