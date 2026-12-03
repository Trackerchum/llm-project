const required = (name: string): string => {
	const value = process.env[name];
	if (!value || !value.trim()) {
		throw new Error(`Missing required environment variable ${name}.`);
	}
	return value.trim();
};

const list = (name: string): string[] | undefined => {
	const items = (process.env[name] ?? "")
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);
	return items.length ? items : undefined;
};

const optional = (name: string): string | undefined => process.env[name]?.trim() || undefined;

const positiveInt = (name: string): number | undefined => {
	const value = optional(name);
	if (value === undefined) {
		return undefined;
	}
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed <= 0) {
		throw new Error(`Environment variable ${name} must be a positive integer.`);
	}
	return parsed;
};

type WebSearchProvider = "searxng" | "duckduckgo" | "off";

const webSearchProvider = (): WebSearchProvider => {
	const value = optional("WEB_SEARCH_PROVIDER")?.toLowerCase();
	if (value === undefined) {
		return optional("SEARXNG_BASE_URL") ? "searxng" : "duckduckgo";
	}
	if (value !== "searxng" && value !== "duckduckgo" && value !== "off") {
		throw new Error("Environment variable WEB_SEARCH_PROVIDER must be searxng, duckduckgo or off.");
	}
	if (value === "searxng" && !optional("SEARXNG_BASE_URL")) {
		throw new Error("WEB_SEARCH_PROVIDER is searxng but SEARXNG_BASE_URL is not set.");
	}
	return value;
};

const getConfig = () => ({
	port: parseInt(required("API_PORT"), 10),
	ollamaBaseUrl: required("OLLAMA_BASE_URL"),
	/** Shared secret the calling server must send in X-Agent-Token. */
	authToken: required("AGENT_TOKEN"),
	/** If set, the agent only connects to MCP servers on these hosts (`host` or `host:port`). */
	mcpAllowedHosts: list("MCP_ALLOWED_HOSTS"),
	/** Search engine for web retrieval. SearXNG falls back to DuckDuckGo if it fails. "off" disables web search. */
	webSearchProvider: webSearchProvider(),
	searxngBaseUrl: optional("SEARXNG_BASE_URL"),
	/** Ollama embedding model for ranking retrieved passages. Unset: rank by keywords (BM25) only. */
	embeddingModel: optional("EMBEDDING_MODEL"),
	/** Context window (tokens) for chat requests. Unset: Ollama's default, which may be too small for search results. */
	ollamaNumCtx: positiveInt("OLLAMA_NUM_CTX"),
});

type Config = ReturnType<typeof getConfig>;

export { getConfig, type Config };
