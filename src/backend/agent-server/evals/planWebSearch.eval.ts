import { createScorer, evalite } from "evalite";
import { Message } from "../src/contracts";
import { ensureSystemPrompt } from "../src/harness/systemPrompt";
import { planWebSearch, WebSearchPlan } from "../src/harness/webSearch/planWebSearch";
import { mcpToOllamaTools } from "../src/ollama";
import { mcpTools } from "./support/mcpTools";
import { modelOptions, modelVariants, ollama } from "./support/ollama";

/**
 * The planner decides, before every answer, whether the latest message needs a web search and writes the queries.
 * Each case is a conversation ending with the message to plan for.
 */

const TODAY = "Wednesday 9 December 2026";
const tools = mcpToOllamaTools(mcpTools);

const user = (content: string): Message => ({ role: "user", content });
const assistant = (content: string): Message => ({ role: "assistant", content });

/** Asks the planner about a conversation, exactly as the agent does before answering it. */
const plan = (conversation: Message[], model: string, mode: "auto" | "always") =>
	planWebSearch({
		ollama,
		model,
		messages: ensureSystemPrompt(conversation),
		tools,
		mode,
		today: TODAY,
		modelOptions,
	});

type DecisionCase = { input: Message[]; expected: { search: boolean } };

const needsSearch = (...conversation: Message[]): DecisionCase => ({ input: conversation, expected: { search: true } });
const noSearch = (...conversation: Message[]): DecisionCase => ({ input: conversation, expected: { search: false } });

const radiohead = [
	user("Tell me about the band Radiohead."),
	assistant(
		"Radiohead are an English rock band formed in Abingdon, Oxfordshire, in 1985. Their albums include OK Computer " +
			"and Kid A.",
	),
];

const decisionCases: DecisionCase[] = [
	// Recent or changing facts, specific things to look up, and requests for sources.
	needsSearch(user("What's the weather going to be like in Manchester this weekend?")),
	needsSearch(user("Who won the most recent Formula 1 Grand Prix?")),
	needsSearch(user("What is the latest version of Node.js?")),
	needsSearch(user("Find me some sources on the health effects of intermittent fasting.")),
	needsSearch(user("How much does a Raspberry Pi 5 cost right now?")),
	needsSearch(user("Who is the current Prime Minister of Japan?")),
	needsSearch(user("Look up the opening hours of the British Museum.")),
	needsSearch(...radiohead, user("When is their next tour?")),
	// Small talk, creative writing, maths, code, opinions, the conversation itself, stable knowledge and tools.
	noSearch(user("Hi there!")),
	noSearch(user("Write a haiku about autumn leaves.")),
	noSearch(user("What is 17 multiplied by 23?")),
	noSearch(user("Write a TypeScript function that reverses a string.")),
	noSearch(user("What's your opinion on tabs versus spaces?")),
	noSearch(user("Explain how photosynthesis works.")),
	noSearch(user("Translate 'good morning' into French.")),
	noSearch(user("Generate a GUID for me.")),
	noSearch(...radiohead, user("Can you say that again in one sentence?")),
];

const searchDecision = createScorer<Message[], WebSearchPlan, { search: boolean }>({
	name: "Search decision",
	description: "1 if the planner searched exactly when the message needs it.",
	scorer: ({ output, expected }) => (output.search === expected.search ? 1 : 0),
});

evalite.each(modelVariants)("Web search planner: when to search", {
	data: decisionCases,
	task: async (conversation, model) => plan(conversation, model, "auto"),
	scorers: [searchDecision],
	columns: ({ input, output, expected }) => [
		{ label: "Message", value: input[input.length - 1].content },
		{ label: "Expected", value: expected?.search ? "search" : "no search" },
		{ label: "Queries", value: output.search ? output.queries.join(" | ") : "(no search)" },
	],
});

/**
 * Each query must make sense on its own, without the conversation: references like "their" resolved to the names they
 * refer to. `terms` are patterns (case-insensitive) that must each appear in at least one query. The planner runs in
 * "always" mode here, so this measures query writing apart from the decision to search.
 */
type QueryCase = { input: Message[]; expected: { terms: string[] } };

const queryCases: QueryCase[] = [
	{ input: [...radiohead, user("When is their next tour?")], expected: { terms: ["radiohead", "tour"] } },
	{
		input: [
			user("I'm thinking about buying a Tesla Model Y."),
			assistant("The Model Y is Tesla's mid-size electric SUV. What would you like to know about it?"),
			user("What does it cost in the UK at the moment?"),
		],
		expected: { terms: ["model y", "uk|united kingdom|£|gbp"] },
	},
	{
		input: [
			user("My favourite football team is Aston Villa."),
			assistant("Nice! Aston Villa play at Villa Park in Birmingham."),
			user("Who's their manager now?"),
		],
		expected: { terms: ["aston villa", "manager|coach|head"] },
	},
	{
		input: [
			user("I'm using the Rust programming language for a side project."),
			assistant("Great choice. What are you building?"),
			user("A CLI. What's the newest stable release?"),
		],
		expected: { terms: ["rust", "release|version|stable"] },
	},
	{
		input: [user("What's the population of Lisbon?")],
		expected: { terms: ["lisbon", "population"] },
	},
];

const standaloneQueries = createScorer<Message[], WebSearchPlan, { terms: string[] }>({
	name: "Standalone queries",
	description: "The share of the expected terms that appear in the queries.",
	scorer: ({ output, expected }) => {
		const queries = output.queries.join("\n");
		const found = expected.terms.filter((term) => new RegExp(term, "i").test(queries));
		return {
			score: found.length / expected.terms.length,
			metadata: { missing: expected.terms.filter((term) => !found.includes(term)) },
		};
	},
});

evalite.each(modelVariants)("Web search planner: standalone queries", {
	data: queryCases,
	task: async (conversation, model) => plan(conversation, model, "always"),
	scorers: [standaloneQueries],
	columns: ({ input, output }) => [
		{ label: "Message", value: input[input.length - 1].content },
		{ label: "Queries", value: output.queries.join(" | ") },
	],
});
