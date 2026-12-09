import { createScorer, evalite } from "evalite";
import { Message } from "../src/contracts";
import { compressContext, estimateTokens } from "../src/harness/compressContext";
import { ensureSystemPrompt } from "../src/harness/systemPrompt";
import { OllamaModelOptions } from "../src/ollama";
import { databaseBug, FactConversation, tripPlanning } from "./support/conversations";
import { modelOptions, modelVariants, ollama } from "./support/ollama";

/**
 * Context compression: when a chat nears the model's context window, the agent replaces its earlier messages with a
 * summary written by the model (see src/harness/compressContext.ts).
 */

/**
 * Small enough that every conversation here goes over the threshold (60% of it) and is summarised, in more than one
 * part for the longer ones, as a long chat would be with a real window.
 */
const CONTEXT_WINDOW = 1536;

const withoutThinking = (text: string) => text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

const matches = (text: string, patterns: string[]) => patterns.filter((pattern) => new RegExp(pattern, "i").test(text));

type CompressionOutput = {
	compressed: boolean;
	compressedMessages: number;
	summary: string;
	answer: string;
};

const compressed = createScorer<FactConversation, CompressionOutput, undefined>({
	name: "Compressed",
	description: "1 if the conversation was summarised. 0 means summarising failed and the run went ahead without.",
	scorer: ({ output }) => (output.compressed ? 1 : 0),
});

const factsKept = createScorer<FactConversation, CompressionOutput, undefined>({
	name: "Facts kept",
	description: "The share of the conversation's key details (names, figures, decisions) that are in the summary.",
	scorer: ({ input, output }) => {
		const kept = matches(output.summary, input.facts);
		return {
			score: kept.length / input.facts.length,
			metadata: { missing: input.facts.filter((fact) => !kept.includes(fact)) },
		};
	},
});

const answersFromSummary = createScorer<FactConversation, CompressionOutput, undefined>({
	name: "Answers from the summary",
	description: "The share of the details a follow-up question asks about that the answer gets right.",
	scorer: ({ input, output }) => matches(output.answer, input.answer).length / input.answer.length,
});

evalite.each(modelVariants)("Context compression: keeps what matters", {
	data: [tripPlanning, databaseBug].map((conversation) => ({ input: conversation })),
	task: async (conversation, model): Promise<CompressionOutput> => {
		const messages = ensureSystemPrompt([
			...conversation.messages,
			{ role: "user", content: conversation.question },
		]);
		const result = await compressContext({
			ollama,
			model,
			modelOptions,
			messages,
			contextWindow: CONTEXT_WINDOW,
		});
		if (!result.compression) {
			return { compressed: false, compressedMessages: 0, summary: "", answer: "" };
		}
		// The follow-up question, answered from the system prompt, the summary and the question alone.
		const reply = await ollama.chat({ messages: result.messages, options: modelOptions }, model);
		if (reply.ok === false) {
			throw new Error(`Ollama failed to answer: ${reply.error} ${reply.body}`);
		}
		return {
			compressed: true,
			compressedMessages: result.compression.compressedMessages,
			summary: result.compression.summary,
			answer: withoutThinking(reply.response.message.content ?? ""),
		};
	},
	scorers: [compressed, factsKept, answersFromSummary],
	columns: ({ input, output }) => [
		{ label: "Conversation", value: input.name },
		{ label: "Messages summarised", value: output.compressedMessages },
		{ label: "Summary length", value: `${output.summary.length} chars` },
	],
});

/**
 * The agent decides when to compress from an estimate of the conversation's tokens (characters / 3.5, numbers and
 * GUIDs at a token a character, plus a few per message and more per tool result), because Ollama has no tokenizer
 * endpoint. This compares the estimate with the model's own count of the
 * same messages. The estimate is meant to err high, so compression comes a little early rather than too late.
 */
type TokenCase = { name: string; messages: Message[] };

type TokenOutput = { estimated: number; counted: number };

const codeConversation: TokenCase = {
	name: "Code",
	messages: [
		{
			role: "user",
			content: "Why does this throw?\n\n```ts\nconst total = items.reduce((sum, item) => sum + item.price);\n```",
		},
		{
			role: "assistant",
			content:
				"Without an initial value, `reduce` uses the first item as the starting `sum`, so the first addition is " +
				"an object plus a number. Pass `0`:\n\n```ts\nconst total = items.reduce((sum, item) => sum + item.price, 0);\n```\n\n" +
				"An empty array would also throw a `TypeError` without the initial value:\n\n```ts\n" +
				"type Item = { id: string; price: number };\n\nexport function totalPrice(items: Item[]): number {\n" +
				"\treturn items.reduce((sum, { price }) => sum + price, 0);\n}\n```",
		},
		{ role: "user", content: "Thanks! Can you add a test with vitest?" },
	],
};

const otherLanguages: TokenCase = {
	name: "German and Japanese",
	messages: [
		{
			role: "user",
			content:
				"Kannst du mir erklären, wie die Mülltrennung in Deutschland funktioniert? Ich bin gerade umgezogen und " +
				"verstehe die verschiedenen Tonnen nicht.",
		},
		{
			role: "assistant",
			content:
				"Gern! Die gelbe Tonne ist für Verpackungen aus Kunststoff und Metall, die blaue für Papier und Pappe, " +
				"die braune für Bioabfall und die schwarze oder graue für Restmüll. Glas bringst du zum Container, " +
				"getrennt nach Weiß-, Braun- und Grünglas. Pfandflaschen gibst du im Supermarkt zurück.",
		},
		{ role: "user", content: "日本ではどうですか？東京に引っ越す予定です。" },
		{
			role: "assistant",
			content:
				"東京では区によってルールが少し違いますが、一般的に燃えるごみ、燃えないごみ、資源ごみ、粗大ごみに分けます。" +
				"収集日は曜日で決まっているので、区のホームページで確認してください。",
		},
		{ role: "user", content: "Danke, das hilft!" },
	],
};

const toolConversation: TokenCase = {
	name: "Tool calls",
	messages: [
		{ role: "user", content: "Generate three GUIDs and tell me today's date." },
		{
			role: "assistant",
			content: "",
			tool_calls: [
				{ id: "call-1", function: { name: "generateGUID", arguments: { count: 3 } } },
				{ id: "call-2", function: { name: "getDate", arguments: { timezone: "UTC" } } },
			],
		},
		{
			role: "tool",
			tool_name: "generateGUID",
			content:
				"3f2a9c4e-7b1d-4e8a-9c0f-5d6e7a8b9c01\n9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e\n0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d",
		},
		{ role: "tool", tool_name: "getDate", content: "Wednesday, 9 December 2026" },
		{
			role: "assistant",
			content:
				"Here are three GUIDs:\n\n- 3f2a9c4e-7b1d-4e8a-9c0f-5d6e7a8b9c01\n- 9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e\n" +
				"- 0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d\n\nToday is Wednesday, 9 December 2026.",
		},
		{ role: "user", content: "Thanks." },
	],
};

const tokenCases: TokenCase[] = [
	{ name: tripPlanning.name, messages: tripPlanning.messages },
	{ name: databaseBug.name, messages: databaseBug.messages },
	codeConversation,
	otherLanguages,
	toolConversation,
];

const estimateAccuracy = createScorer<TokenCase, TokenOutput, undefined>({
	name: "Estimate accuracy",
	description: "1 minus the estimate's error as a share of the model's count (0 when off by 100% or more).",
	scorer: ({ output }) => Math.max(0, 1 - Math.abs(output.estimated - output.counted) / output.counted),
});

const errsHigh = createScorer<TokenCase, TokenOutput, undefined>({
	name: "Errs high",
	description: "1 if the estimate is at least the model's count, so compression would not come too late.",
	scorer: ({ output }) => (output.estimated >= output.counted ? 1 : 0),
});

evalite.each(modelVariants)("Context compression: token estimate", {
	data: tokenCases.map((tokenCase) => ({ input: tokenCase })),
	task: async ({ messages }, model): Promise<TokenOutput> => {
		const conversation = ensureSystemPrompt(messages);
		// One token of reply is enough: only the count of the prompt matters. Ollama counts the whole prompt, even
		// the part it reuses from an earlier request.
		const options = { ...modelOptions, num_predict: 1 } as OllamaModelOptions;
		const response = await ollama.chat({ messages: conversation, options }, model);
		if (response.ok === false) {
			throw new Error(`Ollama failed: ${response.error} ${response.body}`);
		}
		if (response.response.prompt_eval_count === undefined) {
			throw new Error("Ollama did not count the prompt.");
		}
		return { estimated: estimateTokens(conversation), counted: response.response.prompt_eval_count };
	},
	scorers: [estimateAccuracy, errsHigh],
	columns: ({ input, output }) => [
		{ label: "Conversation", value: input.name },
		{ label: "Estimated", value: output.estimated },
		{ label: "Counted by model", value: output.counted },
		{ label: "Ratio", value: (output.estimated / output.counted).toFixed(2) },
	],
});
