import { Message, ToolCall } from "../contracts";
import { logger } from "../logging";
import { OllamaChatMessage, OllamaClient, OllamaTool } from "../ollama";
import { AgentError } from "./AgentError";
import { parsePseudoToolCallFromContent } from "./pseudoToolCalls";

type AssistantTurn = { content: string; toolCalls: ToolCall[] };

type RequestAssistantTurnArgs = {
	ollama: Pick<OllamaClient, "chat">;
	model: string;
	/** Mutated: recovery prompts are appended when the model hallucinates a tool call. */
	messages: Message[];
	tools: OllamaTool[];
};

const noop = async (): Promise<null> => null;

/**
 * Asks the model for its next assistant message and returns its text and tool calls.
 *
 * Handles models that emit tool calls as plain text:
 * - a pseudo tool call for a known tool is converted into a real tool call;
 * - a pseudo tool call for an unknown tool triggers one recovery re-prompt (appended to `messages`).
 */
const requestAssistantTurn = async ({
	ollama,
	model,
	messages,
	tools,
}: RequestAssistantTurnArgs): Promise<AssistantTurn> => {
	const chat = async (actionName: string): Promise<OllamaChatMessage> => {
		const response = await logger(actionName, () => ollama.chat({ messages, tools }, model));
		if (response.ok === false) {
			throw new AgentError(response.statusCode, response.error, { body: response.body });
		}
		return response.response.message;
	};

	const message = await chat("Ollama chat");
	let content = message.content ?? "";
	let toolCalls = message.tool_calls ?? [];

	if (toolCalls.length) {
		return { content, toolCalls };
	}

	const fallbackToolParse = parsePseudoToolCallFromContent(content, tools);
	if (fallbackToolParse.toolCalls.length) {
		await logger("fallbackPseudoToolCallUsed", noop, {
			fallback_tool_call_count: fallbackToolParse.toolCalls.length,
			fallback_tool_names: fallbackToolParse.toolCalls.map((toolCall) => toolCall.function.name),
		});
		// Content contains pseudo tool-call JSON; replace with empty content to prevent echoing it.
		return { content: "", toolCalls: fallbackToolParse.toolCalls };
	}

	if (!fallbackToolParse.isPseudoToolCallPayload || !fallbackToolParse.unknownToolNames.length) {
		return { content, toolCalls };
	}

	await logger("hallucinatedPseudoToolCall", noop, {
		unknown_tool_count: fallbackToolParse.unknownToolNames.length,
		unknown_tool_names: fallbackToolParse.unknownToolNames,
	});

	messages.push({ role: "assistant", content });
	messages.push({
		role: "user",
		content:
			`Only call available tools that are relevant. Unavailable requested tool(s): ${fallbackToolParse.unknownToolNames.join(", ")}. ` +
			`Available tools: ${tools.map((tool) => tool.function.name).join(", ")}. ` +
			"Do not output tool-call JSON as plain text. Use only valid tool calls, or if you already have enough tool output, answer directly.",
	});

	const recovered = await chat("Ollama chat recovery unavailable tool");
	content = recovered.content ?? "";
	toolCalls = recovered.tool_calls ?? [];

	if (!toolCalls.length) {
		const recoveredToolParse = parsePseudoToolCallFromContent(content, tools);
		if (recoveredToolParse.toolCalls.length) {
			await logger("fallbackPseudoToolCallUsed", noop, {
				fallback_tool_call_count: recoveredToolParse.toolCalls.length,
				fallback_tool_names: recoveredToolParse.toolCalls.map((toolCall) => toolCall.function.name),
			});
			return { content: "", toolCalls: recoveredToolParse.toolCalls };
		}
	}

	return { content, toolCalls };
};

export { requestAssistantTurn, type AssistantTurn };
