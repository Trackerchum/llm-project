import { decodeEntities } from "../extract/decodeEntities";
import { SearchProvider, SearchResult } from "../types";

const TIMEOUT_MS = 8000;

const toText = (html: string): string =>
	decodeEntities(html.replace(/<[^>]+>/g, ""))
		.replace(/\s+/g, " ")
		.trim();

/**
 * DuckDuckGo links go through a redirect (`/l/?uddg=<target>`); returns the target. Returns null for a link to
 * DuckDuckGo itself that is not such a redirect: ads are listed like results but link to `/y.js?ad_domain=...`,
 * an ad click tracker, not to a page with anything to read.
 */
const resolveResultUrl = (href: string): string | null => {
	try {
		const url = new URL(decodeEntities(href), "https://duckduckgo.com");
		const redirectTarget = url.searchParams.get("uddg");
		if (redirectTarget === null && /(^|\.)duckduckgo\.com$/i.test(url.hostname)) {
			return null;
		}
		const target = redirectTarget ?? url.toString();
		return /^https?:\/\//i.test(target) ? target : null;
	} catch {
		return null;
	}
};

/** Pulls the results out of a lite.duckduckgo.com results page. */
const parseLiteResults = (html: string): SearchResult[] => {
	const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].filter((match) =>
		/class\s*=\s*(['"])[^'"]*\bresult-link\b[^'"]*\1/i.test(match[1]),
	);
	const snippets = [
		...html.matchAll(/<td\b[^>]*class\s*=\s*(['"])[^'"]*\bresult-snippet\b[^'"]*\1[^>]*>([\s\S]*?)<\/td>/gi),
	].map((match) => toText(match[2]));

	const results: SearchResult[] = [];
	anchors.forEach((anchor, index) => {
		const href = /href\s*=\s*(['"])(.*?)\1/i.exec(anchor[1])?.[2];
		const url = href ? resolveResultUrl(href) : null;
		if (url) {
			results.push({ title: toText(anchor[2]) || url, url, snippet: snippets[index] ?? "" });
		}
	});
	return results;
};

/**
 * Scrapes DuckDuckGo's lite HTML results page. Needs no setup, but DuckDuckGo may answer automated traffic with a
 * challenge page instead of results, so prefer SearXNG and keep this as the fallback.
 */
const createDuckDuckGoSearch = (): SearchProvider => ({
	name: "duckduckgo",
	search: async (query, { limit, signal }) => {
		const timeout = AbortSignal.timeout(TIMEOUT_MS);
		const response = await fetch("https://lite.duckduckgo.com/lite/", {
			method: "POST",
			headers: {
				"Content-Type": "application/x-www-form-urlencoded",
				"User-Agent": "Mozilla/5.0 (compatible; agent-server/0.1)",
				Accept: "text/html",
			},
			body: new URLSearchParams({ q: query }).toString(),
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
		});
		if (!response.ok) {
			throw new Error(`DuckDuckGo returned HTTP ${response.status}`);
		}

		const html = await response.text();
		const results = parseLiteResults(html);
		if (!results.length && /anomaly|captcha|challenge/i.test(html)) {
			throw new Error("DuckDuckGo answered with a bot challenge instead of results");
		}
		return results.slice(0, limit);
	},
});

export { createDuckDuckGoSearch, parseLiteResults };
