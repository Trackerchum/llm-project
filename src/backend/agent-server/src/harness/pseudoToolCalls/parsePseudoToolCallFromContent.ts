import { randomUUID } from "node:crypto";
import { ToolCall } from "../../contracts";
import { normaliseToolCallArguments } from "./normaliseToolCallArguments";
import { parseLooseArgumentsFromContent } from "./parseLooseArgumentsFromContent";

type ToolWithName = { function: { name: string } };

type PseudoToolCallParseResult = {
	toolCalls: ToolCall[];
	unknownToolNames: string[];
	isPseudoToolCallPayload: boolean;
};

const noPseudoToolCall = (): PseudoToolCallParseResult => ({
	toolCalls: [],
	unknownToolNames: [],
	isPseudoToolCallPayload: false,
});

const parseLoosePseudoToolCallFromContent = (content: string, tools: ToolWithName[]): PseudoToolCallParseResult => {
	const toolNamePattern = /"(name|functionName|tool)"\s*:\s*"([^"]+)"/i;
	const match = toolNamePattern.exec(content);
	if (!match) {
		return noPseudoToolCall();
	}

	const toolName = (match[2] ?? "").trim();
	if (!toolName) {
		return { toolCalls: [], unknownToolNames: [], isPseudoToolCallPayload: true };
	}

	const knownToolNames = new Set(tools.map((tool) => tool.function.name));
	if (!knownToolNames.has(toolName)) {
		return { toolCalls: [], unknownToolNames: [toolName], isPseudoToolCallPayload: true };
	}

	return {
		toolCalls: [
			{
				id: randomUUID(),
				function: {
					index: 0,
					name: toolName,
					arguments: parseLooseArgumentsFromContent(content),
				},
			},
		],
		unknownToolNames: [],
		isPseudoToolCallPayload: true,
	};
};

/**
 * Some models emit a tool call as plain assistant text (e.g. {"name": "getDate", "parameters": {}}) instead
 * of a real tool call. This detects that and converts it into proper tool calls for the known `tools`.
 */
const parsePseudoToolCallFromContent = (
	content: string | undefined,
	tools: ToolWithName[],
): PseudoToolCallParseResult => {
	if (!content || !content.trim()) {
		return noPseudoToolCall();
	}

	const parsedContent = content
		.trim()
		.replace(/^```(?:json)?\s*/i, "")
		.replace(/\s*```$/, "");
	let payload: unknown;

	try {
		payload = JSON.parse(parsedContent);
	} catch {
		return parseLoosePseudoToolCallFromContent(parsedContent, tools);
	}

	const pseudoToolCalls = Array.isArray(payload) ? payload : [payload];
	const toolNames = new Set(tools.map((tool) => tool.function.name));
	const unknownToolNames = new Set<string>();
	let isPseudoToolCallPayload = false;

	const parsedCalls = pseudoToolCalls.map((entry) => {
		if (!entry || typeof entry !== "object") {
			return null;
		}

		const candidate = entry as {
			name?: unknown;
			functionName?: unknown;
			tool?: unknown;
			parameters?: unknown;
			arguments?: unknown;
			args?: unknown;
		};
		const toolNameCandidate = [candidate.name, candidate.functionName, candidate.tool].find(
			(value) => typeof value === "string" && value.trim().length > 0,
		);
		if (!toolNameCandidate || typeof toolNameCandidate !== "string") {
			return null;
		}

		isPseudoToolCallPayload = true;
		const toolName = toolNameCandidate.trim();
		if (!toolNames.has(toolName)) {
			unknownToolNames.add(toolName);
			return null;
		}

		const argumentsValue = [candidate.arguments, candidate.parameters, candidate.args].find(
			(value) => value !== undefined,
		);

		return {
			id: randomUUID(),
			function: {
				index: 0,
				name: toolName,
				arguments: normaliseToolCallArguments(argumentsValue),
			},
		} satisfies ToolCall;
	});

	return {
		toolCalls: parsedCalls.filter((value) => value !== null) as ToolCall[],
		unknownToolNames: Array.from(unknownToolNames),
		isPseudoToolCallPayload,
	};
};

export { parsePseudoToolCallFromContent, type PseudoToolCallParseResult };
