import { randomUUID } from "node:crypto";
import {
	AgentRunRequest,
	ContextUsage,
	McpServerConfig,
	Message,
	ToolCall,
	WebSearchMode,
	WebSearchRecord,
} from "../../contracts";

const WEB_SEARCH_MODES: WebSearchMode[] = ["auto", "always", "off"];

type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value);

// `id` is optional because chats stored by older versions may have tool calls without one.
const isToolCall = (value: unknown): value is Omit<ToolCall, "id"> & { id?: string } =>
	isRecord(value) &&
	(value.id === undefined || typeof value.id === "string") &&
	isRecord(value.function) &&
	typeof value.function.name === "string" &&
	isRecord(value.function.arguments);

const isWebSearchRecord = (value: unknown): value is WebSearchRecord =>
	isRecord(value) &&
	typeof value.searchedOn === "string" &&
	Array.isArray(value.sources) &&
	value.sources.every(
		(source) =>
			isRecord(source) &&
			typeof source.id === "number" &&
			typeof source.title === "string" &&
			typeof source.url === "string",
	) &&
	Array.isArray(value.passages) &&
	value.passages.every(
		(passage) => isRecord(passage) && typeof passage.sourceId === "number" && typeof passage.text === "string",
	);

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

const isContextUsage = (value: unknown): value is ContextUsage =>
	isRecord(value) &&
	typeof value.model === "string" &&
	isCount(value.tokens) &&
	isCount(value.messages) &&
	isCount(value.contextWindow) &&
	typeof value.compressAt === "number" &&
	typeof value.estimated === "boolean";

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const isImageList = (value: unknown): value is string[] =>
	Array.isArray(value) &&
	value.every(
		(image) => typeof image === "string" && image.length > 0 && image.length % 4 === 0 && BASE64.test(image),
	);

const validateMessage = (value: unknown, index: number): string | null => {
	if (!isRecord(value)) {
		return `messages[${index}] must be an object.`;
	}

	if (typeof value.content !== "string") {
		return `messages[${index}].content must be a string.`;
	}

	switch (value.role) {
		case "system":
			return null;
		case "user":
			if (value.images !== undefined && !isImageList(value.images)) {
				return `messages[${index}].images must be an array of base64-encoded images.`;
			}
			return value.webSearch === undefined || isWebSearchRecord(value.webSearch)
				? null
				: `messages[${index}].webSearch is invalid.`;
		case "assistant":
			if (
				value.tool_calls !== undefined &&
				(!Array.isArray(value.tool_calls) || !value.tool_calls.every(isToolCall))
			) {
				return `messages[${index}].tool_calls is invalid.`;
			}
			return null;
		case "tool":
			return typeof value.tool_name === "string" ? null : `messages[${index}].tool_name must be a string.`;
		default:
			return `messages[${index}].role must be one of system, user, assistant, tool.`;
	}
};

type ValidateRunRequestOptions = {
	/** If set, MCP server URLs must point at one of these hosts (`host` or `host:port`). */
	allowedMcpHosts?: string[];
};

const validateMcpServers = (value: unknown, allowedHosts?: string[]): string | null => {
	if (!Array.isArray(value)) {
		return "mcpServers must be an array.";
	}

	const names = new Set<string>();
	for (const [index, server] of value.entries()) {
		if (!isRecord(server)) {
			return `mcpServers[${index}] must be an object.`;
		}

		if (typeof server.name !== "string" || !server.name.trim()) {
			return `mcpServers[${index}].name must be a non-empty string.`;
		}

		if (names.has(server.name)) {
			return `mcpServers[${index}].name "${server.name}" is duplicated.`;
		}
		names.add(server.name);

		let url: URL;
		try {
			url = new URL(String(server.url));
		} catch {
			return `mcpServers[${index}].url must be a valid URL.`;
		}
		if (url.protocol !== "http:" && url.protocol !== "https:") {
			return `mcpServers[${index}].url must use http or https.`;
		}
		if (allowedHosts && !allowedHosts.includes(url.host) && !allowedHosts.includes(url.hostname)) {
			return `mcpServers[${index}].url host "${url.host}" is not allowed.`;
		}

		if (
			server.headers !== undefined &&
			(!isRecord(server.headers) || !Object.values(server.headers).every((header) => typeof header === "string"))
		) {
			return `mcpServers[${index}].headers must be an object of strings.`;
		}
	}

	return null;
};

const withToolCallIds = (message: Message): Message =>
	message.role === "assistant" && message.tool_calls
		? {
				...message,
				tool_calls: message.tool_calls.map((toolCall) => ({ ...toolCall, id: toolCall.id ?? randomUUID() })),
			}
		: message;

const validateRunRequest = (
	body: unknown,
	options: ValidateRunRequestOptions = {},
): ValidationResult<AgentRunRequest> => {
	if (!isRecord(body)) {
		return { ok: false, error: "Invalid request body." };
	}

	const { model, messages, mcpServers, webSearch, contextUsage } = body;

	if (typeof model !== "string" || !model.trim()) {
		return { ok: false, error: "Error, model must be a non-empty string." };
	}

	if (!Array.isArray(messages) || messages.length === 0) {
		return { ok: false, error: "Error, messages must be a non-empty array." };
	}

	for (const [index, message] of messages.entries()) {
		const error = validateMessage(message, index);
		if (error) {
			return { ok: false, error };
		}
	}

	if (mcpServers !== undefined) {
		const error = validateMcpServers(mcpServers, options.allowedMcpHosts);
		if (error) {
			return { ok: false, error };
		}
	}

	if (webSearch !== undefined && !WEB_SEARCH_MODES.includes(webSearch as WebSearchMode)) {
		return { ok: false, error: `webSearch must be one of ${WEB_SEARCH_MODES.join(", ")}.` };
	}

	if (contextUsage !== undefined && !isContextUsage(contextUsage)) {
		return { ok: false, error: "contextUsage is invalid." };
	}

	return {
		ok: true,
		value: {
			model: model.trim(),
			messages: (messages as Message[]).map(withToolCallIds),
			mcpServers: mcpServers as McpServerConfig[] | undefined,
			...(webSearch !== undefined ? { webSearch: webSearch as WebSearchMode } : {}),
			...(contextUsage !== undefined ? { contextUsage: contextUsage as ContextUsage } : {}),
		},
	};
};

export { validateRunRequest, type ValidationResult, type ValidateRunRequestOptions };
