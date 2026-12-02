import type { McpServerConfig } from "@AgentContracts";

/**
 * The MCP servers the agent may use tools from on behalf of a chat request.
 * Today this is the single built-in MCP server; it is the place to add more (or to load them per user).
 */
export const getMcpServers = (): McpServerConfig[] => [
	{ name: "main", url: new URL("/mcp", process.env.MCP_BASE_URL).toString() },
];
