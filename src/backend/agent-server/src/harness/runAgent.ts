import { AgentRunProgressEvent, AgentRunRequest, AgentRunSuccess, McpServerConfig, Message } from "../contracts";
import { mcpToOllamaTools, OllamaClient, OllamaModelOptions } from "../ollama";
import { WebRetriever } from "../rag";
import { TurnStream } from "./deltaGate";
import { createMcpToolbox, emptyToolbox, McpToolbox } from "./mcpToolbox";
import { requestAssistantTurn } from "./requestAssistantTurn";
import { ensureSystemPrompt } from "./systemPrompt";
import { formatSourceList } from "./webSearch/citeSources";
import { searchTheWeb } from "./webSearch/searchTheWeb";

/** After this many rounds of tool calls the model is told to answer with what it has and tools are withdrawn. */
const DEFAULT_MAX_TOOL_ROUNDS = 5;

type RunAgentDeps = {
	ollama: Pick<OllamaClient, "chat">;
	/** Connects to the MCP servers for the lifetime of one run. */
	openToolbox?: (configs: McpServerConfig[]) => Promise<McpToolbox>;
	maxToolRounds?: number;
	/** Searches the web for context before the model answers. Without it, runs never search. */
	webRetriever?: WebRetriever;
	/** Model parameters sent with every chat request (e.g. a larger `num_ctx` to fit search results). */
	modelOptions?: OllamaModelOptions;
};

type RunAgentOptions = {
	/**
	 * Called as the run progresses: the answer's text as it is generated, and tool and web search activity. Without
	 * it the model's replies are not streamed.
	 */
	onEvent?: (event: AgentRunProgressEvent) => void;
	/** Aborts the run (e.g. the caller went away). The run then rejects. */
	signal?: AbortSignal;
};

const lastIndexOfUserMessage = (messages: Message[]): number => {
	for (let index = messages.length - 1; index >= 0; index--) {
		if (messages[index].role === "user") {
			return index;
		}
	}
	return -1;
};

/**
 * Runs the agent: optionally search the web and put the most relevant passages in front of the model, then loop:
 * ask the model, run any tools it calls (via MCP), feed results back, repeat until it answers. Stateless: everything
 * needed is in `request`, everything produced is in the result.
 * Throws AgentError for failures that should be reported with a specific HTTP status.
 */
const runAgent = async (
	request: AgentRunRequest,
	deps: RunAgentDeps,
	options: RunAgentOptions = {},
): Promise<AgentRunSuccess> => {
	const { ollama, maxToolRounds = DEFAULT_MAX_TOOL_ROUNDS, modelOptions } = deps;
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
		const webSearch = await searchTheWeb({
			ollama,
			model: request.model,
			messages,
			mode: request.webSearch ?? "auto",
			retriever: deps.webRetriever,
			modelOptions,
			onEvent,
			signal,
		});

		// The model sees the question with the search results; the transcript keeps the question as asked.
		const questionIndex = lastIndexOfUserMessage(messages);
		const question = messages[questionIndex];
		if (webSearch) {
			messages[questionIndex] = { role: "user", content: webSearch.augmentedQuestion };
		}

		const finish = (answer: string): AgentRunSuccess => {
			const sourceList = webSearch ? formatSourceList(answer, webSearch.sources) : "";
			if (sourceList) {
				stream?.delta(sourceList);
			}
			const response = answer + sourceList;
			messages[questionIndex] = question;
			messages.push({ role: "assistant", content: response });
			return { ok: true, response, messages };
		};

		let tools = mcpToOllamaTools(toolbox.tools);
		let toolsWithdrawn = false;
		let toolRounds = 0;

		for (;;) {
			signal?.throwIfAborted();
			const turn = await requestAssistantTurn({
				ollama,
				model: request.model,
				messages,
				tools,
				modelOptions,
				stream,
				signal,
			});

			if (!turn.toolCalls.length || toolsWithdrawn) {
				return finish(turn.content);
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
