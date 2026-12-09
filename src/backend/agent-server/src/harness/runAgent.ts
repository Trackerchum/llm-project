import {
	AgentRunProgressEvent,
	AgentRunRequest,
	AgentRunSuccess,
	ContextUsage,
	McpServerConfig,
	Message,
} from "../contracts";
import { mcpToOllamaTools, OllamaClient, OllamaModelOptions } from "../ollama";
import { WebRetriever } from "../rag";
import { AgentError } from "./AgentError";
import { compressContext, DEFAULT_COMPRESS_AT, estimateTokens } from "./compressContext";
import { TurnStream } from "./deltaGate";
import { createMcpToolbox, emptyToolbox, McpToolbox } from "./mcpToolbox";
import { requestAssistantTurn } from "./requestAssistantTurn";
import { ensureSystemPrompt } from "./systemPrompt";
import { formatSourceList } from "./webSearch/citeSources";
import { lastUserIndex } from "./webSearch/planWebSearch";
import { recordSearch, showSearchRecords } from "./webSearch/searchRecords";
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
	/**
	 * Whether a model can read images. Only asked when the conversation has images. Without it every model is
	 * assumed to, and Ollama reports any that cannot.
	 */
	canReadImages?: (model: string) => Promise<boolean>;
	/**
	 * The model's context window, in tokens. With it, a conversation that would fill too much of it is summarised
	 * before the model answers (see compressContext), and the run reports how much of it the conversation fills.
	 * Without it, conversations are never compressed.
	 */
	contextWindow?: (model: string) => Promise<number>;
	/** The share of the context window a conversation may fill before it is compressed. Defaults to 0.6. */
	compressContextAt?: number;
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

const hasImages = (message: Message) => message.role === "user" && !!message.images?.length;

const withoutImages = (message: Message): Message => {
	if (message.role !== "user" || !message.images) {
		return message;
	}
	const { images: _images, ...rest } = message;
	return rest;
};

/** Ollama, with every image left out of the conversation, for a model that cannot read them. */
const hidingImages = (ollama: RunAgentDeps["ollama"]): RunAgentDeps["ollama"] => ({
	chat: (chat, model, options) =>
		ollama.chat({ ...chat, messages: chat.messages.map(withoutImages) }, model, options),
});

/**
 * The Ollama client to run with. A model that cannot read images still gets the conversation, without its earlier
 * images, but a message to answer that comes with images is an error: the answer would ignore them.
 */
const ollamaForModel = async (request: AgentRunRequest, deps: RunAgentDeps): Promise<RunAgentDeps["ollama"]> => {
	if (!deps.canReadImages || !request.messages.some(hasImages)) {
		return deps.ollama;
	}
	if (await deps.canReadImages(request.model)) {
		return deps.ollama;
	}
	const latest = request.messages[lastUserIndex(request.messages)];
	if (latest && hasImages(latest)) {
		throw new AgentError(
			400,
			`The model ${request.model} cannot read images. Choose a model that can, or send the message without them.`,
		);
	}
	return hidingImages(deps.ollama);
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
	const { maxToolRounds = DEFAULT_MAX_TOOL_ROUNDS, modelOptions } = deps;
	const ollama = await ollamaForModel(request, deps);
	const { onEvent, signal } = options;
	const openToolbox = deps.openToolbox ?? createMcpToolbox;
	const stream: TurnStream | undefined = onEvent && {
		delta: (content) => onEvent({ type: "delta", content }),
		discard: () => onEvent({ type: "discard" }),
	};

	// A conversation too long for the model's context window is summarised first, keeping the system prompt and the
	// question as they are. How long it is comes from the model's count of it in the previous run, if that was with
	// the same model (each model counts tokens its own way).
	const contextWindow = deps.contextWindow ? await deps.contextWindow(request.model) : undefined;
	const compressAt = deps.compressContextAt ?? DEFAULT_COMPRESS_AT;
	const previousUsage = request.contextUsage?.model === request.model ? request.contextUsage : undefined;
	const { messages, compression } = contextWindow
		? await compressContext({
				ollama,
				model: request.model,
				messages: ensureSystemPrompt(request.messages),
				contextWindow,
				compressAt,
				measured: previousUsage && { tokens: previousUsage.tokens, messages: previousUsage.messages },
				modelOptions,
				onEvent,
				signal,
			})
		: { messages: ensureSystemPrompt(request.messages), compression: undefined };
	const mcpServers = request.mcpServers ?? [];
	const toolbox = mcpServers.length ? await openToolbox(mcpServers) : emptyToolbox;

	try {
		// The question to answer, without any search record from an earlier attempt (a new one replaces it).
		const questionIndex = lastUserIndex(messages);
		const questionMessage = questionIndex === -1 ? undefined : messages[questionIndex];
		const question = questionMessage?.content;
		const questionImages =
			questionMessage?.role === "user" && questionMessage.images ? { images: questionMessage.images } : {};
		if (question !== undefined) {
			messages[questionIndex] = { role: "user", content: question, ...questionImages };
		}
		// Earlier questions are shown to the model with the search evidence their answers were based on.
		const hideSearchRecords = showSearchRecords(messages);

		let tools = mcpToOllamaTools(toolbox.tools);
		const webSearch = await searchTheWeb({
			ollama,
			model: request.model,
			messages,
			tools,
			mode: request.webSearch ?? "auto",
			retriever: deps.webRetriever,
			modelOptions,
			onEvent,
			signal,
		});

		// The model sees the question with the search results in it.
		if (webSearch) {
			messages[questionIndex] = { role: "user", content: webSearch.augmentedQuestion, ...questionImages };
		}

		/** `tokens` is the model's count of the conversation by the end of the run, if it gave one. */
		const finish = (answer: string, tokens: number | undefined): AgentRunSuccess => {
			const sourceList = webSearch ? formatSourceList(webSearch.context.sources) : "";
			if (sourceList) {
				stream?.delta(sourceList);
			}
			const response = answer + sourceList;

			// The transcript keeps each question as it was asked, with a record of the evidence used to answer it.
			hideSearchRecords();
			if (question !== undefined) {
				const record = webSearch && recordSearch(webSearch.context, answer, webSearch.searchedOn);
				messages[questionIndex] = {
					role: "user",
					content: question,
					...questionImages,
					...(record ? { webSearch: record } : {}),
				};
			}
			messages.push({ role: "assistant", content: response });
			const contextUsage: ContextUsage | undefined = contextWindow
				? {
						model: request.model,
						tokens: tokens ?? estimateTokens(messages),
						messages: messages.length,
						contextWindow,
						compressAt,
						estimated: tokens === undefined,
					}
				: undefined;
			return {
				ok: true,
				response,
				messages,
				...(compression ? { compression } : {}),
				...(contextUsage ? { contextUsage } : {}),
			};
		};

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
				return finish(turn.content, turn.tokens);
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
