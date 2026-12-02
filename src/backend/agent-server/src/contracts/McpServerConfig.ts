/** An MCP server (streamable HTTP) the agent may use tools from during a run. */
type McpServerConfig = {
	/** Unique within a request. Used to disambiguate tools whose names collide across servers. */
	name: string;
	/** Full URL of the MCP HTTP endpoint, e.g. http://mcp-server:6001/mcp */
	url: string;
	/** Extra headers sent with every request to this server (e.g. authorization). Treated as secret. */
	headers?: Record<string, string>;
};

export { type McpServerConfig };
