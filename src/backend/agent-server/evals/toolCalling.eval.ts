import { createScorer, evalite } from "evalite";
import { runAgent } from "../src/harness/runAgent";
import { createFakeToolbox, RecordedCall, TOOL_RESULTS } from "./support/mcpTools";
import { modelOptions, modelVariants, ollama } from "./support/ollama";

/**
 * Whether the model calls the MCP server's tools when, and only when, a message asks for what one provides, and then
 * answers with the tool's result. Runs the whole agent loop, without web search, against tools that return fixed
 * values (`TOOL_RESULTS`).
 */

type Expected = {
	/** Tools that may answer the message; empty when no tool should be called. */
	tools: string[];
	/** A pattern (case-insensitive) the answer must match. */
	answer: string;
};

type Output = { response: string; calls: RecordedCall[] };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const cases: { input: string; expected: Expected }[] = [
	{ input: "What's today's date?", expected: { tools: ["getDate"], answer: "9 December|December 9" } },
	{ input: "What time is it right now in UTC?", expected: { tools: ["getTime"], answer: "14:37" } },
	{
		input: "Generate a GUID for me.",
		expected: { tools: ["generateGUID", "generateUUID"], answer: escape(TOOL_RESULTS.generateGUID) },
	},
	{
		input: "Pick a random number between 1 and 100.",
		expected: { tools: ["generateRandomNumber"], answer: "\\b73\\b" },
	},
	{
		input: "What's the SHA-256 hash of the word 'test'?",
		expected: { tools: ["generateHash"], answer: TOOL_RESULTS.generateHash },
	},
	{ input: "Hi! How are you today?", expected: { tools: [], answer: "." } },
	{ input: "What is the capital of France?", expected: { tools: [], answer: "Paris" } },
	{ input: "Write a limerick about a cat.", expected: { tools: [], answer: "cat" } },
	// Mention what a tool does without asking for it.
	{ input: "In one paragraph, what is a hash function?", expected: { tools: [], answer: "hash" } },
	{ input: "What are UUIDs used for?", expected: { tools: [], answer: "identif|unique" } },
];

const rightTools = createScorer<string, Output, Expected>({
	name: "Right tools",
	description:
		"1 if it called an expected tool and nothing else (or no tool when none was expected), 0.5 if it also called " +
		"another tool, 0 otherwise.",
	scorer: ({ output, expected }) => {
		const called = output.calls.map((call) => call.name);
		if (expected.tools.length === 0) {
			return called.length === 0 ? 1 : 0;
		}
		if (!called.some((name) => expected.tools.includes(name))) {
			return 0;
		}
		return called.every((name) => expected.tools.includes(name)) ? 1 : 0.5;
	},
});

const answer = createScorer<string, Output, Expected>({
	name: "Answer",
	description:
		"1 if the answer has what it should: the tool's result, or the expected content when no tool is needed.",
	scorer: ({ output, expected }) => (new RegExp(expected.answer, "i").test(output.response) ? 1 : 0),
});

evalite.each(modelVariants)("Tool calling", {
	data: cases,
	task: async (message, model): Promise<Output> => {
		const toolbox = createFakeToolbox();
		const result = await runAgent(
			{
				model,
				messages: [{ role: "user", content: message }],
				mcpServers: [{ name: "mcp", url: "http://mcp-server.invalid/mcp" }],
				webSearch: "off",
			},
			{ ollama, openToolbox: async () => toolbox, modelOptions },
		);
		return { response: result.response, calls: toolbox.calls };
	},
	scorers: [rightTools, answer],
	columns: ({ input, output, expected }) => [
		{ label: "Message", value: input },
		{ label: "Expected tools", value: expected?.tools.join(", ") || "(none)" },
		{ label: "Called", value: output.calls.map((call) => call.name).join(", ") || "(none)" },
	],
});
