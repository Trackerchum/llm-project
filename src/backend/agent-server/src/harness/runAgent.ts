import { AgentRunRequest, AgentRunSuccess, McpServerConfig } from "../contracts";
import { mcpToOllamaTools, OllamaClient } from "../ollama";
import { createMcpToolbox, emptyToolbox, McpToolbox } from "./mcpToolbox";
import { requestAssistantTurn } from "./requestAssistantTurn";
import { ensureSystemPrompt } from "./systemPrompt";

/** After this many rounds of tool calls the model is told to answer with what it has and tools are withdrawn. */
const DEFAULT_MAX_TOOL_ROUNDS = 5;

type RunAgentDeps = {
	ollama: Pick<OllamaClient, "chat">;
	/** Connects to the MCP servers for the lifetime of one run. */
	openToolbox?: (configs: McpServerConfig[]) => Promise<McpToolbox>;
	maxToolRounds?: number;
};

/**
 * Runs the agent loop: ask the model, run any tools it calls (via MCP), feed results back, repeat until it
 * answers. Stateless: everything needed is in `request`, everything produced is in the result.
 * Throws AgentError for failures that should be reported with a specific HTTP status.
 */
const runAgent = async (request: AgentRunRequest, deps: RunAgentDeps): Promise<AgentRunSuccess> => {
	const { ollama, maxToolRounds = DEFAULT_MAX_TOOL_ROUNDS } = deps;
	const openToolbox = deps.openToolbox ?? createMcpToolbox;

	const messages = ensureSystemPrompt(request.messages);
	const mcpServers = request.mcpServers ?? [];
	const toolbox = mcpServers.length ? await openToolbox(mcpServers) : emptyToolbox;

	try {
		let tools = mcpToOllamaTools(toolbox.tools);
		let toolsWithdrawn = false;
		let toolRounds = 0;

		for (;;) {
			const turn = await requestAssistantTurn({ ollama, model: request.model, messages, tools });

			if (!turn.toolCalls.length || toolsWithdrawn) {
				messages.push({ role: "assistant", content: turn.content });
				return { ok: true, response: turn.content, messages };
			}

			messages.push({ role: "assistant", content: turn.content, tool_calls: turn.toolCalls });

			const outcomes = await Promise.all(
				turn.toolCalls.map((toolCall) => toolbox.callTool(toolCall.function.name, toolCall.function.arguments)),
			);
			turn.toolCalls.forEach((toolCall, index) => {
				messages.push({ role: "tool", content: outcomes[index].content, tool_name: toolCall.function.name });
			});

			toolRounds++;
			if (toolRounds >= maxToolRounds) {
				tools = [];
				toolsWithdrawn = true;
				messages.push({ role: "user", content: "Respond with only the information you currently have." });
			}
		}
	} finally {
		await toolbox.close();
	}
};

export { runAgent, DEFAULT_MAX_TOOL_ROUNDS, type RunAgentDeps };
