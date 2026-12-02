import { AgentRunProgressEvent, AgentRunRequest, AgentRunSuccess, McpServerConfig } from "../contracts";
import { mcpToOllamaTools, OllamaClient } from "../ollama";
import { TurnStream } from "./deltaGate";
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

type RunAgentOptions = {
	/**
	 * Called as the run progresses: the answer's text as it is generated, and tool activity. Without it the model's
	 * replies are not streamed.
	 */
	onEvent?: (event: AgentRunProgressEvent) => void;
	/** Aborts the run (e.g. the caller went away). The run then rejects. */
	signal?: AbortSignal;
};

/**
 * Runs the agent loop: ask the model, run any tools it calls (via MCP), feed results back, repeat until it
 * answers. Stateless: everything needed is in `request`, everything produced is in the result.
 * Throws AgentError for failures that should be reported with a specific HTTP status.
 */
const runAgent = async (
	request: AgentRunRequest,
	deps: RunAgentDeps,
	options: RunAgentOptions = {},
): Promise<AgentRunSuccess> => {
	const { ollama, maxToolRounds = DEFAULT_MAX_TOOL_ROUNDS } = deps;
	const { onEvent, signal } = options;
	const openToolbox = deps.openToolbox ?? createMcpToolbox;
	const stream: TurnStream | undefined = onEvent && {
		delta: (content) => onEvent({ type: "delta", content }),
		discard: () => onEvent({ type: "discard" }),
	};

	const messages = ensureSystemPrompt(request.messages);
	const mcpServers = request.mcpServers ?? [];
	const toolbox = mcpServers.length ? await openToolbox(mcpServers) : emptyToolbox;

	try {
		let tools = mcpToOllamaTools(toolbox.tools);
		let toolsWithdrawn = false;
		let toolRounds = 0;

		for (;;) {
			signal?.throwIfAborted();
			const turn = await requestAssistantTurn({ ollama, model: request.model, messages, tools, stream, signal });

			if (!turn.toolCalls.length || toolsWithdrawn) {
				messages.push({ role: "assistant", content: turn.content });
				return { ok: true, response: turn.content, messages };
			}

			messages.push({ role: "assistant", content: turn.content, tool_calls: turn.toolCalls });

			const outcomes = await Promise.all(
				turn.toolCalls.map(async (toolCall) => {
					const name = toolCall.function.name;
					onEvent?.({ type: "tool_call", name });
					const outcome = await toolbox.callTool(name, toolCall.function.arguments);
					onEvent?.({ type: "tool_result", name, ok: outcome.ok });
					return outcome;
				}),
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

export { runAgent, DEFAULT_MAX_TOOL_ROUNDS, type RunAgentDeps, type RunAgentOptions };
