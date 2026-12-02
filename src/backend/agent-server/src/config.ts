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

const getConfig = () => ({
	port: parseInt(required("API_PORT"), 10),
	ollamaBaseUrl: required("OLLAMA_BASE_URL"),
	/** Shared secret the calling server must send in X-Agent-Token. */
	authToken: required("AGENT_TOKEN"),
	/** If set, the agent only connects to MCP servers on these hosts (`host` or `host:port`). */
	mcpAllowedHosts: list("MCP_ALLOWED_HOSTS"),
});

type Config = ReturnType<typeof getConfig>;

export { getConfig, type Config };
