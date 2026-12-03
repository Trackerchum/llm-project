/** One hit from a web search engine. */
type SearchResult = {
	title: string;
	url: string;
	/** The engine's short excerpt of the page. */
	snippet: string;
};

type SearchOptions = {
	limit: number;
	signal?: AbortSignal;
};

/** A web search engine. Throws if the engine could not be queried; returns [] if it found nothing. */
type SearchProvider = {
	name: string;
	search: (query: string, options: SearchOptions) => Promise<SearchResult[]>;
};

/** A downloaded web page. */
type FetchedPage = {
	/** The URL the content came from, after redirects. */
	url: string;
	contentType: string;
	body: string;
};

type FetchPage = (url: string, signal?: AbortSignal) => Promise<FetchedPage>;

/** Embeds texts with an embedding model. Returns one vector per input, in order. */
type Embed = (texts: string[], kind: "query" | "document", signal?: AbortSignal) => Promise<number[][]>;

/** A page the retrieved passages came from, numbered for citation. */
type Source = {
	/** 1-based, in order of relevance. The model cites a source as [id]. */
	id: number;
	title: string;
	url: string;
};

/** A piece of a source's text chosen as relevant to the question. */
type Passage = {
	sourceId: number;
	text: string;
};

/** What a web retrieval produced for one question. */
type RetrievedContext = {
	queries: string[];
	/** Only sources that have at least one passage, ordered by id. */
	sources: Source[];
	/** Grouped by source and ordered by source id, then by position in the page. */
	passages: Passage[];
};

export {
	type SearchResult,
	type SearchOptions,
	type SearchProvider,
	type FetchedPage,
	type FetchPage,
	type Embed,
	type Source,
	type Passage,
	type RetrievedContext,
};
