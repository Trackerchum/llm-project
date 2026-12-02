import { MCPListTool } from "../mcp";

type ToolRoute = { serverName: string; toolName: string };

type ToolRouting = {
	/** Every tool across all servers, under the name the model sees. */
	tools: MCPListTool[];
	/** Maps a name the model called back to the server and original tool name. */
	resolve: (exposedName: string) => ToolRoute | undefined;
};

const sanitise = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "_");

/**
 * Merges tools from several MCP servers into one list. Names stay as the server defines them unless two servers
 * expose the same name, in which case both are prefixed with their server name (`server__tool`).
 */
const buildToolRouting = (servers: { serverName: string; tools: MCPListTool[] }[]): ToolRouting => {
	const nameCounts = new Map<string, number>();
	for (const server of servers) {
		for (const tool of server.tools) {
			nameCounts.set(tool.name, (nameCounts.get(tool.name) ?? 0) + 1);
		}
	}

	const routes = new Map<string, ToolRoute>();
	const tools: MCPListTool[] = [];

	for (const server of servers) {
		for (const tool of server.tools) {
			const exposedName =
				(nameCounts.get(tool.name) ?? 0) > 1 ? `${sanitise(server.serverName)}__${tool.name}` : tool.name;
			routes.set(exposedName, { serverName: server.serverName, toolName: tool.name });
			tools.push({ ...tool, name: exposedName });
		}
	}

	return { tools, resolve: (exposedName) => routes.get(exposedName) };
};

export { buildToolRouting, type ToolRoute, type ToolRouting };
