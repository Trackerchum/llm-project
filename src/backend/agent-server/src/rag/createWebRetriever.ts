import { logger } from "../logging";
import { chunkText } from "./chunk/chunkText";
import { htmlToText } from "./extract/htmlToText";
import { bm25Scores, tokenize } from "./rank/bm25";
import { cosineSimilarity, rankIndexes, reciprocalRankFusion } from "./rank/fuse";
import { Embed, FetchPage, Passage, RetrievedContext, SearchProvider, SearchResult, Source } from "./types";

type WebRetrieverDeps = {
	search: SearchProvider;
	fetchPage: FetchPage;
	/** Without it, passages are ranked by keyword relevance (BM25) alone. */
	embed?: Embed;
};

type WebRetrieverOptions = {
	/** Results asked of the search engine for each query. */
	resultsPerQuery?: number;
	/** Pages downloaded per question, across all queries. */
	maxPages?: number;
	maxPassages?: number;
	maxPassagesPerSource?: number;
	/** Total characters of passage text handed to the model. */
	charBudget?: number;
	/** Chunks embedded per question (the best by keyword relevance, plus each page's opening). */
	maxChunksToEmbed?: number;
};

type WebRetriever = {
	/**
	 * Searches for `queries`, reads the top pages and picks the passages most relevant to `question`. Throws if the
	 * search engine could not be queried at all; finding nothing returns an empty context.
	 */
	retrieve: (queries: string[], question: string, signal?: AbortSignal) => Promise<RetrievedContext>;
};

/** One search hit with the text read from its page. */
type Page = { result: SearchResult; title: string; chunks: string[] };

type Candidate = { page: number; position: number; text: string };

/** Pages whose text is shorter than this fall back to the search engine's snippet. */
const MIN_PAGE_TEXT = 200;

const normaliseUrl = (url: string): string => {
	try {
		const parsed = new URL(url);
		parsed.hash = "";
		return parsed
			.toString()
			.replace(/\/$/, "")
			.replace(/^https?:\/\/(www\.)?/i, "");
	} catch {
		return url;
	}
};

/** Takes the results of several queries in turns (1st of each, then 2nd of each, ...), skipping duplicate URLs. */
const interleave = (resultLists: SearchResult[][], limit: number): SearchResult[] => {
	const seen = new Set<string>();
	const merged: SearchResult[] = [];
	const longest = Math.max(0, ...resultLists.map((list) => list.length));
	for (let position = 0; position < longest && merged.length < limit; position++) {
		for (const list of resultLists) {
			const result = list[position];
			if (result && !seen.has(normaliseUrl(result.url)) && merged.length < limit) {
				seen.add(normaliseUrl(result.url));
				merged.push(result);
			}
		}
	}
	return merged;
};

const jaccard = (a: Set<string>, b: Set<string>): number => {
	let shared = 0;
	a.forEach((token) => {
		if (b.has(token)) {
			shared++;
		}
	});
	return shared / (a.size + b.size - shared || 1);
};

const createWebRetriever = (deps: WebRetrieverDeps, options: WebRetrieverOptions = {}): WebRetriever => {
	const {
		resultsPerQuery = 6,
		maxPages = 6,
		maxPassages = 8,
		maxPassagesPerSource = 3,
		charBudget = 6000,
		maxChunksToEmbed = 24,
	} = options;

	const search = async (queries: string[], signal?: AbortSignal): Promise<SearchResult[]> => {
		const settled = await Promise.allSettled(
			queries.map((query) => deps.search.search(query, { limit: resultsPerQuery, signal })),
		);
		const succeeded = settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
		if (!succeeded.length) {
			throw (settled[0] as PromiseRejectedResult).reason;
		}
		return interleave(succeeded, maxPages);
	};

	const readPage = async (result: SearchResult, signal?: AbortSignal): Promise<Page> => {
		let title = result.title;
		let text = "";
		try {
			const fetched = await deps.fetchPage(result.url, signal);
			if (fetched.contentType.toLowerCase().startsWith("text/plain")) {
				text = fetched.body;
			} else {
				const extracted = htmlToText(fetched.body);
				title = extracted.title || title;
				text = extracted.text;
			}
		} catch {
			// Unreachable, blocked, too slow or not a web page: use the search engine's snippet instead.
		}
		const chunks = text.length >= MIN_PAGE_TEXT ? chunkText(text) : result.snippet ? [result.snippet] : [];
		return { result, title, chunks };
	};

	/** Ranks candidates by keyword relevance and (if available) embedding similarity, best first. */
	const rank = async (
		candidates: Candidate[],
		pages: Page[],
		queries: string[],
		question: string,
		signal?: AbortSignal,
	): Promise<Candidate[]> => {
		const documents = candidates.map((candidate) => `${pages[candidate.page].title}\n${candidate.text}`);
		const keywordRanking = rankIndexes(bm25Scores([question, ...queries].join(" "), documents));
		if (!deps.embed) {
			return keywordRanking.map((index) => candidates[index]);
		}

		// Embedding every chunk of every page is slow, so only embed the likeliest: the best by keywords, and the
		// opening of each page (often a summary, and phrased differently from the question).
		const shortlist = [
			...new Set([
				...keywordRanking.slice(0, maxChunksToEmbed),
				...candidates.flatMap((candidate, index) => (candidate.position === 0 ? [index] : [])),
			]),
		];
		try {
			const queryTexts = [...new Set([question, ...queries])];
			const [queryVectors, documentVectors] = await Promise.all([
				deps.embed(queryTexts, "query", signal),
				deps.embed(
					shortlist.map((index) => documents[index]),
					"document",
					signal,
				),
			]);
			// From here on, positions in `shortlist` stand for the candidates.
			const similarity = documentVectors.map((documentVector) =>
				Math.max(...queryVectors.map((queryVector) => cosineSimilarity(queryVector, documentVector))),
			);
			const positionInShortlist = new Map(shortlist.map((index, position) => [index, position]));
			const keywordOrder = keywordRanking.flatMap((index) => {
				const position = positionInShortlist.get(index);
				return position === undefined ? [] : [position];
			});
			const fused = reciprocalRankFusion([keywordOrder, rankIndexes(similarity)], shortlist.length);
			return rankIndexes(fused).map((position) => candidates[shortlist[position]]);
		} catch (error) {
			signal?.throwIfAborted();
			console.warn(
				JSON.stringify({
					action_name: "Embedding rerank skipped",
					reason: String((error as Error)?.message ?? error),
				}),
			);
			return keywordRanking.map((index) => candidates[index]);
		}
	};

	/** Takes the best candidates within the limits, skipping near-duplicates, and numbers their sources. */
	const select = (ranked: Candidate[], pages: Page[], queries: string[]): RetrievedContext => {
		const chosen: (Candidate & { tokens: Set<string> })[] = [];
		const perPage = new Map<number, number>();
		let used = 0;

		for (const candidate of ranked) {
			if (chosen.length >= maxPassages) {
				break;
			}
			if (
				(perPage.get(candidate.page) ?? 0) >= maxPassagesPerSource ||
				used + candidate.text.length > charBudget
			) {
				continue;
			}
			const tokens = new Set(tokenize(candidate.text));
			if (chosen.some((other) => jaccard(tokens, other.tokens) > 0.8)) {
				continue;
			}
			chosen.push({ ...candidate, tokens });
			perPage.set(candidate.page, (perPage.get(candidate.page) ?? 0) + 1);
			used += candidate.text.length;
		}

		// Number sources in the order their best passage was chosen.
		const sourceIds = new Map<number, number>();
		chosen.forEach((candidate) => {
			if (!sourceIds.has(candidate.page)) {
				sourceIds.set(candidate.page, sourceIds.size + 1);
			}
		});
		const sources: Source[] = [...sourceIds].map(([page, id]) => ({
			id,
			title: pages[page].title,
			url: pages[page].result.url,
		}));
		const sourceId = (candidate: Candidate) => sourceIds.get(candidate.page) ?? 0;
		const passages: Passage[] = chosen
			.sort((a, b) => sourceId(a) - sourceId(b) || a.position - b.position)
			.map((candidate) => ({ sourceId: sourceId(candidate), text: candidate.text }));

		return { queries, sources, passages };
	};

	return {
		retrieve: async (queries, question, signal) => {
			const results = await logger("Web retrieval: search", () => search(queries, signal), {
				query_count: queries.length,
			});
			if (!results.length) {
				return { queries, sources: [], passages: [] };
			}

			const pages = await logger(
				"Web retrieval: read pages",
				() => Promise.all(results.map((result) => readPage(result, signal))),
				{ page_count: results.length },
			);
			signal?.throwIfAborted();

			const candidates: Candidate[] = pages.flatMap((page, pageIndex) =>
				page.chunks.map((text, position) => ({ page: pageIndex, position, text })),
			);
			const ranked = await logger(
				"Web retrieval: rank",
				() => rank(candidates, pages, queries, question, signal),
				{
					chunk_count: candidates.length,
					embeddings: Boolean(deps.embed),
				},
			);
			return select(ranked, pages, queries);
		},
	};
};

export { createWebRetriever, interleave, type WebRetriever, type WebRetrieverDeps, type WebRetrieverOptions };
