import { Message, ToolCall } from "../contracts";
import { logger } from "../logging";
import { OllamaChatMessage, OllamaClient, OllamaModelOptions, OllamaTool } from "../ollama";
import { AgentError } from "./AgentError";
import { createDeltaGate, TurnStream } from "./deltaGate";
import { parsePseudoToolCallFromContent } from "./pseudoToolCalls";

type AssistantTurn = { content: string; toolCalls: ToolCall[] };

type RequestAssistantTurnArgs = {
	ollama: Pick<OllamaClient, "chat">;
	model: string;
	/** Mutated: recovery prompts are appended when the model hallucinates a tool call. */
	messages: Message[];
	tools: OllamaTool[];
	modelOptions?: OllamaModelOptions;
	/** If set, the reply is streamed into it. Text that turns out to be a tool call is held back or discarded. */
	stream?: TurnStream;
	signal?: AbortSignal;
};

const noop = async (): Promise<null> => null;

/**
 * Asks the model for its next assistant message and returns its text and tool calls.
 *
 * Handles models that emit tool calls as plain text:
 * - a pseudo tool call for a known tool is converted into a real tool call;
 * - a pseudo tool call for an unknown tool triggers one recovery re-prompt (appended to `messages`).
 *
 * When streaming, text ends up in `stream` only for a reply without tool calls; any other text that was already
 * streamed is retracted with `stream.discard()`.
 */
const requestAssistantTurn = async ({
	ollama,
	model,
	messages,
	tools,
	modelOptions,
	stream,
	signal,
}: RequestAssistantTurnArgs): Promise<AssistantTurn> => {
	const gate = stream ? createDeltaGate(stream) : undefined;

	const chat = async (actionName: string): Promise<OllamaChatMessage> => {
		const response = await logger(actionName, () =>
			ollama.chat(
				{ messages, tools, ...(modelOptions ? { options: modelOptions } : {}) },
				model,
				gate ? { onDelta: gate.push, signal } : { signal },
			),
		);
		if (response.ok === false) {
			throw new AgentError(response.statusCode, response.error, { body: response.body });
		}
		return response.response.message;
	};

	/** The reply is final: release held text (if it was the answer) or retract it (if it was a tool call). */
	const settle = (turn: AssistantTurn): AssistantTurn => {
		if (turn.toolCalls.length) {
			gate?.discard();
		} else {
			gate?.flush();
		}
		return turn;
	};

	const message = await chat("Ollama chat");
	let content = message.content ?? "";
	let toolCalls = message.tool_calls ?? [];

	if (toolCalls.length) {
		return settle({ content, toolCalls });
	}

	const fallbackToolParse = parsePseudoToolCallFromContent(content, tools);
	if (fallbackToolParse.toolCalls.length) {
		await logger("fallbackPseudoToolCallUsed", noop, {
			fallback_tool_call_count: fallbackToolParse.toolCalls.length,
			fallback_tool_names: fallbackToolParse.toolCalls.map((toolCall) => toolCall.function.name),
		});
		// Content contains pseudo tool-call JSON; replace with empty content to prevent echoing it.
		return settle({ content: "", toolCalls: fallbackToolParse.toolCalls });
	}

	if (!fallbackToolParse.isPseudoToolCallPayload || !fallbackToolParse.unknownToolNames.length) {
		return settle({ content, toolCalls });
	}

	// The reply was a call to a tool that does not exist; it is not the answer.
	gate?.discard();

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
			return settle({ content: "", toolCalls: recoveredToolParse.toolCalls });
		}
	}

	return settle({ content, toolCalls });
};

export { requestAssistantTurn, type AssistantTurn };
