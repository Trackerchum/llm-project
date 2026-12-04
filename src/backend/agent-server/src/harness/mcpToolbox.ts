import { McpServerConfig } from "../contracts";
import { measure } from "../telemetry";
import { MCPClient, MCPListTool } from "../mcp";
import { AgentError } from "./AgentError";
import { buildToolRouting } from "./toolRouting";

type ToolOutcome = { ok: boolean; content: string };

/** The tools of one or more MCP servers, connected for the duration of a single agent run. */
type McpToolbox = {
	tools: MCPListTool[];
	callTool: (exposedName: string, args: Record<string, unknown>) => Promise<ToolOutcome>;
	close: () => Promise<void>;
};

type McpConnection = { serverName: string; client: MCPClient; sessionId: string; tools: MCPListTool[] };

type CreateMcpClient = (config: McpServerConfig) => MCPClient;

const defaultCreateClient: CreateMcpClient = (config) => new MCPClient(config.url, config.headers);

const connect = async (config: McpServerConfig, createClient: CreateMcpClient): Promise<McpConnection> => {
	const client = createClient(config);
	let sessionId: string | null = null;

	try {
		const initializeResult = await measure(`MCP initialize (${config.name})`, () =>
			client.initialize({
				protocolVersion: "2024-11-05",
				capabilities: {},
				clientInfo: { name: "agent-server", version: "0.1.0" },
			}),
		);
		if ("error" in initializeResult.response) {
			throw new AgentError(
				502,
				`MCP server "${config.name}" failed to initialize: ${initializeResult.response.error.message}`,
				initializeResult.response.error,
			);
		}
		if (!initializeResult.sessionId) {
			throw new AgentError(502, `MCP server "${config.name}" initialized but did not return a session id.`);
		}
		sessionId = initializeResult.sessionId;

		await measure(`MCP sendInitialized (${config.name})`, () => client.sendInitialized(sessionId));

		const toolsResponse = await measure(`MCP toolsList (${config.name})`, () => client.toolsList(sessionId, {}));
		if ("error" in toolsResponse) {
			throw new AgentError(
				502,
				`MCP server "${config.name}" failed to list tools: ${toolsResponse.error.message}`,
				toolsResponse.error,
			);
		}

		return {
			serverName: config.name,
			client,
			sessionId,
			tools: (toolsResponse.result.tools ?? []) as MCPListTool[],
		};
	} catch (error) {
		if (sessionId) {
			await client.closeSession(sessionId);
		}
		if (error instanceof AgentError) {
			throw error;
		}
		throw new AgentError(
			502,
			`MCP server "${config.name}" is unavailable: ${String((error as Error)?.message ?? error)}`,
		);
	}
};

const extractContent = (result: Record<string, unknown>): string => {
	const content = Array.isArray(result.content) ? (result.content as { type?: string; text?: unknown }[]) : [];
	const texts = content
		.filter((part) => part?.type === "text" && typeof part.text === "string")
		.map((part) => part.text as string);
	return texts.length ? texts.join("\n") : JSON.stringify(result);
};

/**
 * Opens a fresh MCP session with every configured server (nothing is kept between runs) and merges their tools.
 * Fails fast: if any server cannot be reached the run fails, and sessions already opened are closed.
 */
const createMcpToolbox = async (
	configs: McpServerConfig[],
	createClient: CreateMcpClient = defaultCreateClient,
): Promise<McpToolbox> => {
	const settled = await Promise.allSettled(configs.map((config) => connect(config, createClient)));
	const connections = settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
	const failure = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");

	const close = async () => {
		await Promise.all(connections.map((connection) => connection.client.closeSession(connection.sessionId)));
	};

	if (failure) {
		await close();
		throw failure.reason;
	}

	const routing = buildToolRouting(
		connections.map((connection) => ({ serverName: connection.serverName, tools: connection.tools })),
	);

	return {
		tools: routing.tools,
		close,
		callTool: async (exposedName, args) => {
			const route = routing.resolve(exposedName);
			const connection = route && connections.find((candidate) => candidate.serverName === route.serverName);
			if (!route || !connection) {
				return { ok: false, content: `Error: tool "${exposedName}" is not available.` };
			}

			const response = await connection.client.callTool(connection.sessionId, {
				name: route.toolName,
				arguments: args,
			});
			if ("error" in response) {
				return { ok: false, content: `Error: tool "${exposedName}" failed: ${response.error.message}` };
			}

			const content = extractContent(response.result);
			return response.result.isError === true
				? { ok: false, content: `Error: tool "${exposedName}" failed: ${content}` }
				: { ok: true, content };
		},
	};
};

const emptyToolbox: McpToolbox = {
	tools: [],
	callTool: async (exposedName) => ({ ok: false, content: `Error: tool "${exposedName}" is not available.` }),
	close: async () => {},
};

export { createMcpToolbox, emptyToolbox, type McpToolbox, type ToolOutcome, type CreateMcpClient };
