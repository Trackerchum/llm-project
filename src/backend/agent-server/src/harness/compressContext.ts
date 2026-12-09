import { AgentRunProgressEvent, ContextCompression, Message } from "../contracts";
import { OllamaClient, OllamaModelOptions } from "../ollama";
import { log, measure } from "../telemetry";
import { AgentError } from "./AgentError";
import { lastUserIndex } from "./webSearch/planWebSearch";
import { showRecord } from "./webSearch/searchRecords";

/**
 * Tokens are estimated from characters. English averages about 4 characters a token; code and most other languages
 * take more tokens, so this errs towards compressing a little early rather than overflowing.
 */
const CHARS_PER_TOKEN = 3.5;

/**
 * Runs of hexadecimal digits (and hyphens) with a digit in them: numbers, hashes, GUIDs. Tokenizers split these
 * finely, some into a token a digit: a GUID takes about a token a character, against 4.5 or more characters a token
 * for English words. Tool results are often made of them.
 */
const DIGIT_RUN = /[0-9A-Fa-f-]*[0-9][0-9A-Fa-f-]*/g;

/** How finely runs with digits in them are taken to be split. */
const DIGIT_RUN_CHARS_PER_TOKEN = 1;

/**
 * What an image is assumed to take up. It varies a lot between vision models (a few hundred tokens to a few
 * thousand), and Ollama doesn't say, so this is a middling guess.
 */
const TOKENS_PER_IMAGE = 768;

/** Each message's role and formatting take a few tokens of their own. */
const TOKENS_PER_MESSAGE = 4;

/**
 * Chat templates wrap a tool result in more than an ordinary message: models were measured adding 10 to 15 tokens
 * around even a one-character result.
 */
const TOKENS_PER_TOOL_RESULT = 10;

/**
 * The conversation is compressed when it would fill more than this share of the context window. The rest is kept for
 * what a run adds: web search results (up to about 1,500 tokens), tool definitions and results, and the answer.
 */
const DEFAULT_COMPRESS_AT = 0.6;

/** The share of the context window each summarising request gives to the conversation, leaving room for the summary. */
const SUMMARY_CHUNK_SHARE = 0.5;

/** Tool results are cut to this many characters for the summary: the answer that used them says what mattered. */
const MAX_TOOL_RESULT_CHARS = 500;

/** Starts the system message that stands in for the messages a summary replaced. */
const SUMMARY_PREFIX =
	"Summary of the conversation so far (the earlier messages were summarised to fit the context window):\n\n";

const SUMMARY_INSTRUCTIONS =
	"You summarise a conversation between a user and an assistant so it can carry on without the original messages. " +
	"Keep everything the conversation may still need: the user's goals, questions, preferences and constraints; " +
	"facts, figures, names, dates, decisions and conclusions; code, commands or text the user may refer back to " +
	"(word for word when short); sources cited; and anything still open or promised. Drop greetings and repetition. " +
	"Write concise notes in the third person ('The user asked...', 'The assistant explained...'), in the language of " +
	"the conversation. Reply with the summary only, without a preamble.";

const isSummary = (message: Message): boolean =>
	message.role === "system" && message.content.startsWith(SUMMARY_PREFIX);

/** A message as the model is shown it, as text, to count its tokens. */
const textOf = (message: Message): string => {
	if (message.role === "user") {
		return message.webSearch ? showRecord(message.content, message.webSearch) : message.content;
	}
	if (message.role === "assistant" && message.tool_calls?.length) {
		return message.content + JSON.stringify(message.tool_calls);
	}
	if (message.role === "tool") {
		return message.tool_name + message.content;
	}
	return message.content;
};

/** Roughly how many tokens a text takes up: numbers, hashes and GUIDs at about a token a character, the rest less. */
const textTokens = (text: string): number => {
	let digitRunChars = 0;
	for (const [run] of text.matchAll(DIGIT_RUN)) {
		digitRunChars += run.length;
	}
	return Math.ceil(digitRunChars / DIGIT_RUN_CHARS_PER_TOKEN + (text.length - digitRunChars) / CHARS_PER_TOKEN);
};

/** The tokens a message takes up beyond its text: its formatting, and any images. */
const overheadTokens = (message: Message): number => {
	switch (message.role) {
		case "user":
			return TOKENS_PER_MESSAGE + (message.images?.length ?? 0) * TOKENS_PER_IMAGE;
		case "tool":
			return TOKENS_PER_MESSAGE + TOKENS_PER_TOOL_RESULT;
		default:
			return TOKENS_PER_MESSAGE;
	}
};

/**
 * Roughly how many tokens a conversation takes up in the model's context window. Meant to err high, so the
 * conversation is compressed a little early rather than overflowing.
 */
const estimateTokens = (messages: Message[]): number =>
	messages.reduce((total, message) => total + overheadTokens(message) + textTokens(textOf(message)), 0);

/** The tokens the first `messages` messages of a conversation took up, as the model counted them. */
type MeasuredTokens = { tokens: number; messages: number };

/**
 * Roughly how many tokens a conversation takes up. The part of it the model has already counted (`measured`) is taken
 * at the model's count, which also covers the tool definitions; only the rest (usually just the new message) is
 * estimated.
 */
const conversationTokens = (messages: Message[], measured?: MeasuredTokens): number =>
	measured && measured.messages > 0 && measured.messages <= messages.length
		? measured.tokens + estimateTokens(messages.slice(measured.messages))
		: estimateTokens(messages);

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A message as the summariser is shown it. Images can't be summarised, so they are only mentioned. */
const describe = (message: Message): string | undefined => {
	switch (message.role) {
		case "system":
			return isSummary(message)
				? `Summary of the conversation before this point:\n${message.content.slice(SUMMARY_PREFIX.length)}`
				: undefined;
		case "user": {
			const images = message.images?.length ? ` [${plural(message.images.length, "image")} attached]` : "";
			return `User${images}: ${message.content}`;
		}
		case "assistant": {
			const calls = (message.tool_calls ?? []).map(
				(call) => `Assistant called the tool ${call.function.name}(${JSON.stringify(call.function.arguments)})`,
			);
			return (
				[message.content && `Assistant: ${message.content}`, ...calls].filter(Boolean).join("\n") || undefined
			);
		}
		case "tool": {
			const result =
				message.content.length > MAX_TOOL_RESULT_CHARS
					? `${message.content.slice(0, MAX_TOOL_RESULT_CHARS)}…`
					: message.content;
			return `Tool ${message.tool_name} returned: ${result}`;
		}
	}
};

/** Some models think out loud in the content; that is not part of the summary. */
const withoutThinking = (text: string) => text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

type SummariseArgs = {
	ollama: Pick<OllamaClient, "chat">;
	model: string;
	modelOptions?: OllamaModelOptions;
	signal?: AbortSignal;
};

/**
 * Summarises messages with the model. A conversation too long to summarise in one request is summarised a part at a
 * time, each request updating the summary of the parts before it, so this works however long the conversation is.
 */
const summarise = async (
	messages: Message[],
	chunkChars: number,
	{ ollama, model, modelOptions, signal }: SummariseArgs,
): Promise<string> => {
	const lines = messages.map(describe).filter((line): line is string => line !== undefined);
	let summary = "";

	const summariseChunk = async (chunk: string[]) => {
		const conversation = chunk.join("\n\n");
		const content = summary
			? `The summary so far:\n${summary}\n\nThe conversation goes on:\n${conversation}\n\n` +
				"Write one summary that covers both."
			: `The conversation:\n${conversation}`;
		const response = await measure("Ollama chat summarise conversation", () =>
			ollama.chat(
				{
					messages: [
						{ role: "system", content: SUMMARY_INSTRUCTIONS },
						{ role: "user", content },
					],
					...(modelOptions ? { options: modelOptions } : {}),
				},
				model,
				{ signal },
			),
		);
		if (response.ok === false) {
			throw new AgentError(response.statusCode, response.error, { body: response.body });
		}
		const text = withoutThinking(response.response.message.content ?? "");
		if (!text) {
			throw new AgentError(502, "The model returned an empty summary.");
		}
		summary = text;
	};

	let chunk: string[] = [];
	let chunkLength = 0;
	for (const line of lines) {
		// Leave room for the summary so far, which goes in with each part after the first.
		const room = Math.max(chunkChars - summary.length, chunkChars / 4);
		const kept = line.length > room ? `${line.slice(0, room)}…` : line;
		if (chunk.length > 0 && chunkLength + kept.length > room) {
			await summariseChunk(chunk);
			chunk = [];
			chunkLength = 0;
		}
		chunk.push(kept);
		chunkLength += kept.length + 2;
	}
	if (chunk.length > 0) {
		await summariseChunk(chunk);
	}
	return summary;
};

type CompressContextArgs = SummariseArgs & {
	/** The conversation, starting with the system prompt and ending with the user message to answer. */
	messages: Message[];
	/** The model's context window, in tokens. */
	contextWindow: number;
	/** The share of the context window the conversation may fill before it is compressed. */
	compressAt?: number;
	/** What the model counted of the conversation in the previous run, if known. */
	measured?: MeasuredTokens;
	onEvent?: (event: AgentRunProgressEvent) => void;
};

/**
 * If the conversation would fill too much of the model's context window, replaces every message between the system
 * prompt and the message to answer with a summary of them, written by the model. The system prompt and the message
 * to answer are kept as they are.
 *
 * If summarising fails the conversation is returned unchanged, so the run can still go ahead (Ollama then drops the
 * start of the conversation itself), and a `failed` event says so.
 */
const compressContext = async ({
	messages,
	contextWindow,
	compressAt = DEFAULT_COMPRESS_AT,
	measured,
	onEvent,
	...summariseArgs
}: CompressContextArgs): Promise<{ messages: Message[]; compression?: ContextCompression }> => {
	const questionIndex = lastUserIndex(messages);
	const [systemPrompt] = messages;
	// Nothing between the system prompt and the question to compress.
	if (systemPrompt?.role !== "system" || questionIndex <= 1) {
		return { messages };
	}
	const estimate = conversationTokens(messages, measured);
	if (estimate <= contextWindow * compressAt) {
		return { messages };
	}

	const earlier = messages.slice(1, questionIndex);
	log.info("Compressing conversation", {
		estimated_tokens: estimate,
		measured_by_model: measured !== undefined,
		context_window: contextWindow,
		compressed_messages: earlier.length,
	});
	onEvent?.({ type: "context_compression", phase: "started" });
	try {
		const chunkChars = Math.floor(contextWindow * SUMMARY_CHUNK_SHARE * CHARS_PER_TOKEN);
		const summary = await summarise(earlier, chunkChars, summariseArgs);
		onEvent?.({ type: "context_compression", phase: "finished" });
		return {
			messages: [
				systemPrompt,
				{ role: "system", content: SUMMARY_PREFIX + summary },
				...messages.slice(questionIndex),
			],
			compression: { summary, compressedMessages: earlier.length },
		};
	} catch (error) {
		if (summariseArgs.signal?.aborted) {
			throw error;
		}
		log.warn("Could not compress the conversation", {
			reason: error instanceof Error ? error.message : `${error}`,
		});
		onEvent?.({ type: "context_compression", phase: "failed" });
		return { messages };
	}
};

export {
	compressContext,
	conversationTokens,
	estimateTokens,
	isSummary,
	SUMMARY_PREFIX,
	DEFAULT_COMPRESS_AT,
	TOKENS_PER_IMAGE,
	TOKENS_PER_TOOL_RESULT,
};
