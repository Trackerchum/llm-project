import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebRetriever, interleave } from "./createWebRetriever";
import { parseLiteResults } from "./search/duckDuckGo";
import { createSearxngSearch } from "./search/searxng";
import { withFallback } from "./search/withFallback";
import { Embed, FetchPage, SearchProvider, SearchResult } from "./types";

describe("createSearxngSearch", () => {
	const realFetch = global.fetch;
	afterEach(() => {
		global.fetch = realFetch;
	});

	it("asks for JSON and keeps results with real URLs, up to the limit", async () => {
		const fetchMock = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						results: [
							{ title: "Broken redirect", url: "http:///go/v1/abc", content: "x" },
							{ title: "No host", url: "https://localhost/", content: "x" },
							{ title: " Good ", url: "https://good.example/a", content: " Snippet " },
							{ url: "https://untitled.example/" },
							{ title: "Over the limit", url: "https://late.example/" },
						],
					}),
				),
		);
		global.fetch = fetchMock as unknown as typeof fetch;

		const results = await createSearxngSearch("http://searxng:8080").search("cats & dogs", { limit: 2 });

		expect(results).toEqual([
			{ title: "Good", url: "https://good.example/a", snippet: "Snippet" },
			{ title: "https://untitled.example/", url: "https://untitled.example/", snippet: "" },
		]);
		const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
		expect(url.origin + url.pathname).toBe("http://searxng:8080/search");
		expect(url.searchParams.get("q")).toBe("cats & dogs");
		expect(url.searchParams.get("format")).toBe("json");
	});

	it("throws on an error status so the fallback engine is used", async () => {
		global.fetch = vi.fn(async () => new Response("forbidden", { status: 403 })) as unknown as typeof fetch;

		await expect(createSearxngSearch("http://searxng:8080").search("q", { limit: 5 })).rejects.toThrow("HTTP 403");
	});
});

const result = (url: string, snippet = `snippet of ${url}`): SearchResult => ({ title: `Title ${url}`, url, snippet });

const html = (title: string, ...paragraphs: string[]) =>
	`<html><head><title>${title}</title></head><body>${paragraphs.map((p) => `<p>${p}</p>`).join("")}</body></html>`;

const filler = (topic: string) =>
	`This paragraph is about ${topic} and nothing else, repeated to be long enough to count as page text. `.repeat(3);

const makeSearch = (results: Record<string, SearchResult[]>): SearchProvider => ({
	name: "fake",
	search: vi.fn(async (query: string) => results[query] ?? []),
});

const makeFetch = (pages: Record<string, string>): FetchPage =>
	vi.fn(async (url: string) => {
		if (!(url in pages)) {
			throw new Error("unreachable");
		}
		return { url, contentType: "text/html", body: pages[url] };
	});

describe("interleave", () => {
	it("alternates between result lists and drops duplicate URLs", () => {
		const merged = interleave(
			[
				[result("https://a.com"), result("https://b.com")],
				[result("https://www.a.com/"), result("https://c.com")],
			],
			10,
		);

		expect(merged.map((r) => r.url)).toEqual(["https://a.com", "https://b.com", "https://c.com"]);
	});
});

describe("createWebRetriever", () => {
	it("reads the top pages and returns the passages that match the question, numbered by source", async () => {
		const retriever = createWebRetriever(
			{
				search: makeSearch({ "llama release": [result("https://a.com"), result("https://b.com")] }),
				fetchPage: makeFetch({
					"https://a.com": html("Gardening", filler("tomatoes"), filler("compost")),
					"https://b.com": html("Llama news", filler("the llama model release date")),
				}),
			},
			{ maxPassages: 2 },
		);

		const context = await retriever.retrieve(["llama release"], "When was the llama model released?");

		expect(context.sources[0]).toEqual({ id: 1, title: "Llama news", url: "https://b.com" });
		expect(context.passages[0]).toEqual({ sourceId: 1, text: expect.stringContaining("llama model release") });
		expect(context.queries).toEqual(["llama release"]);
	});

	it("falls back to the search snippet when a page cannot be read", async () => {
		const retriever = createWebRetriever({
			search: makeSearch({ q: [result("https://down.com", "The answer is 42.")] }),
			fetchPage: makeFetch({}),
		});

		const context = await retriever.retrieve(["q"], "what is the answer");

		expect(context.sources).toEqual([{ id: 1, title: "Title https://down.com", url: "https://down.com" }]);
		expect(context.passages).toEqual([{ sourceId: 1, text: "The answer is 42." }]);
	});

	it("caps passages per source and keeps them in page order", async () => {
		// Distinct words in every paragraph, so no two chunks look like duplicates.
		const paragraphs = Array.from(
			{ length: 8 },
			(_, i) => `Fact ${i} about rust: ${Array.from({ length: 50 }, (_, j) => `w${i}x${j}`).join(" ")}.`,
		);
		const retriever = createWebRetriever(
			{
				search: makeSearch({ rust: [result("https://rust.com")] }),
				fetchPage: makeFetch({ "https://rust.com": html("Rust", ...paragraphs) }),
			},
			{ maxPassagesPerSource: 2, charBudget: 100_000 },
		);

		const context = await retriever.retrieve(["rust"], "rust facts");

		expect(context.passages).toHaveLength(2);
		const positions = context.passages.map((passage) => paragraphs.findIndex((p) => passage.text.includes(p)));
		expect(positions[0]).toBeLessThan(positions[1]);
	});

	it("uses embedding similarity to rank passages, and falls back to keywords if embedding fails", async () => {
		const pages = {
			// About the topic, but without the query's word.
			"https://a.com": html(
				"Felines",
				"Felines are small carnivorous mammals that people keep as companions. They groom themselves, sleep " +
					"most of the day and hunt mice. Domestic felines live for around fifteen years and communicate " +
					"with purrs, meows and body language.",
			),
			"https://b.com": html(
				"All about cats",
				"Cats cats cats: everything about cats. Cats are popular pets, and cats appear in countless internet " +
					"videos. Owners of cats should provide cats with fresh water, food and a clean litter box every day.",
			),
			// Has the query's word once, but is about something else.
			"https://c.com": html(
				"Furniture shop",
				"Our shop sells furniture, lamps and rugs. Some customers ask whether cats scratch sofas; we " +
					"recommend scratch-resistant fabric. Delivery is free on orders over fifty pounds and returns are " +
					"accepted for thirty days.",
			),
		};
		const search = makeSearch({
			cats: [result("https://a.com"), result("https://b.com"), result("https://c.com")],
		});
		// Embeds the felines page close to the query and everything else far away.
		const embed: Embed = vi.fn(async (texts: string[], kind: string) =>
			texts.map((text) => (kind === "query" || text.includes("Felines") ? [1, 0] : [0, 1])),
		);
		const urls = (context: { sources: { url: string }[] }) => context.sources.map((source) => source.url);

		const withEmbeddings = createWebRetriever({ search, fetchPage: makeFetch(pages), embed }, { maxPassages: 2 });
		expect(urls(await withEmbeddings.retrieve(["cats"], "cats"))).toEqual(["https://b.com", "https://a.com"]);
		expect(embed).toHaveBeenCalledWith(["cats"], "query", undefined);

		const failingEmbed: Embed = vi.fn(async () => {
			throw new Error("model not found");
		});
		const withoutEmbeddings = createWebRetriever(
			{ search, fetchPage: makeFetch(pages), embed: failingEmbed },
			{ maxPassages: 2 },
		);
		expect(urls(await withoutEmbeddings.retrieve(["cats"], "cats"))).toEqual(["https://b.com", "https://c.com"]);
	});

	it("returns an empty context when the search finds nothing, and throws when it fails", async () => {
		const empty = createWebRetriever({ search: makeSearch({}), fetchPage: makeFetch({}) });
		await expect(empty.retrieve(["q"], "q")).resolves.toEqual({ queries: ["q"], sources: [], passages: [] });

		const broken = createWebRetriever({
			search: {
				name: "broken",
				search: async () => {
					throw new Error("engine down");
				},
			},
			fetchPage: makeFetch({}),
		});
		await expect(broken.retrieve(["q"], "q")).rejects.toThrow("engine down");
	});
});

describe("withFallback", () => {
	const failing: SearchProvider = {
		name: "failing",
		search: async () => {
			throw new Error("down");
		},
	};
	const empty: SearchProvider = { name: "empty", search: async () => [] };
	const working: SearchProvider = { name: "working", search: async () => [result("https://x.com")] };

	it("uses the next provider when one fails or finds nothing", async () => {
		await expect(withFallback([failing, working]).search("q", { limit: 5 })).resolves.toHaveLength(1);
		await expect(withFallback([empty, working]).search("q", { limit: 5 })).resolves.toHaveLength(1);
	});

	it("throws only if every provider failed", async () => {
		await expect(withFallback([failing, failing]).search("q", { limit: 5 })).rejects.toThrow("down");
		await expect(withFallback([failing, empty]).search("q", { limit: 5 })).resolves.toEqual([]);
	});
});

describe("parseLiteResults", () => {
	it("reads results and unwraps DuckDuckGo's redirect links", () => {
		const page = `<table>
			<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&amp;rut=x" class='result-link'>Example &amp; Co</a></td></tr>
			<tr><td class='result-snippet'>An <b>example</b> snippet.</td></tr>
			<tr><td><a href="https://other.com/" class="result-link">Other</a></td></tr>
			<tr><td class="result-snippet">Second.</td></tr>
		</table>`;

		expect(parseLiteResults(page)).toEqual([
			{ title: "Example & Co", url: "https://example.com/a", snippet: "An example snippet." },
			{ title: "Other", url: "https://other.com/", snippet: "Second." },
		]);
	});

	it("skips ads, keeping each result's own snippet", () => {
		const page = `<table>
			<tr class="result-sponsored"><td><a rel="nofollow" href="//duckduckgo.com/y.js?ad_domain=amazon.co.uk&amp;ad_provider=bingv7aa&amp;ad_type=txad&amp;u3=https%3A%2F%2Fwww.bing.com%2Faclick" class='result-link'>Amazon.co.uk : pc games new releases</a></td></tr>
			<tr class="result-sponsored"><td class='result-snippet'>Buy now.</td></tr>
			<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.ign.com%2Farticles%2Fbest&amp;rut=x" class='result-link'>The Best Games of 2026</a></td></tr>
			<tr><td class='result-snippet'>Our picks.</td></tr>
			<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fduckduckgo.com%2Fabout&amp;rut=x" class='result-link'>About DuckDuckGo</a></td></tr>
			<tr><td class='result-snippet'>Privacy, simplified.</td></tr>
		</table>`;

		expect(parseLiteResults(page)).toEqual([
			{ title: "The Best Games of 2026", url: "https://www.ign.com/articles/best", snippet: "Our picks." },
			{ title: "About DuckDuckGo", url: "https://duckduckgo.com/about", snippet: "Privacy, simplified." },
		]);
	});
});
