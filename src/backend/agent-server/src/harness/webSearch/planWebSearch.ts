import { Message } from "../../contracts";
import { logger } from "../../logging";
import { OllamaClient, OllamaModelOptions } from "../../ollama";
import { extractBalancedObject } from "../pseudoToolCalls";

type WebSearchPlan = { search: boolean; queries: string[] };

type PlanWebSearchArgs = {
	ollama: Pick<OllamaClient, "chat">;
	model: string;
	/** The conversation, ending with the user message to answer. */
	messages: Message[];
	/** "always" searches even if the model thinks it is unnecessary (the model still writes the queries). */
	mode: "auto" | "always";
	today: string;
	modelOptions?: OllamaModelOptions;
	signal?: AbortSignal;
};

const MAX_QUERIES = 3;
const MAX_QUERY_LENGTH = 200;
const HISTORY_MESSAGES = 6;
const HISTORY_MESSAGE_CHARS = 600;

const PLAN_SCHEMA = {
	type: "object",
	properties: {
		search: { type: "boolean" },
		queries: { type: "array", items: { type: "string" } },
	},
	required: ["search", "queries"],
};

const buildPlannerPrompt = (today: string) =>
	"You decide whether answering the user's latest message needs a web search, and if so you write the search queries. " +
	`Today's date is ${today}.\n\n` +
	"Search when the answer depends on facts that are recent or change over time (news, events, prices, releases, " +
	"versions, sports results, weather, who currently holds a role), facts that are specific or niche (a particular " +
	"product, company, person, place, paper, statistic or quote), or when the user asks you to look something up, " +
	"check something, or give sources. " +
	"Do not search for greetings or small talk, opinions, creative writing, maths, coding help, rewriting or " +
	"summarising text the user provided, or well-known general knowledge that does not change.\n\n" +
	`Write at most ${MAX_QUERIES} queries, each short like something typed into a search engine. Each query must make ` +
	'sense on its own without the conversation: replace words like "it", "they" or "that one" with what they refer ' +
	"to. Include the year when the question is about something recent.\n\n" +
	'Reply with JSON only, for example {"search": true, "queries": ["..."]} or {"search": false, "queries": []}.';

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** The conversation as plain text for the planner: recent user messages and assistant answers only. */
const describeConversation = (messages: Message[], latest: string): string => {
	const history = messages
		.filter(
			(message) =>
				message.role === "user" ||
				(message.role === "assistant" && message.content.trim() && !message.tool_calls?.length),
		)
		.slice(-HISTORY_MESSAGES - 1, -1)
		.map(
			(message) =>
				`${message.role === "user" ? "User" : "Assistant"}: ${truncate(message.content, HISTORY_MESSAGE_CHARS)}`,
		);

	return [
		history.length ? `Conversation so far:\n${history.join("\n")}\n` : "",
		`Latest user message:\n${truncate(latest, 2000)}`,
	].join("\n");
};

/** Reads the planner's reply, tolerating text around the JSON. Returns null if it cannot be understood. */
const parsePlan = (content: string): WebSearchPlan | null => {
	const start = content.indexOf("{");
	const json = start === -1 ? null : extractBalancedObject(content, start);
	if (!json) {
		return null;
	}
	try {
		const value = JSON.parse(json) as { search?: unknown; queries?: unknown };
		const search = value.search === true || value.search === "true";
		const queries = Array.isArray(value.queries)
			? value.queries
					.filter((query): query is string => typeof query === "string")
					.map((query) => query.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH))
					.filter(Boolean)
			: [];
		return { search, queries: [...new Set(queries)].slice(0, MAX_QUERIES) };
	} catch {
		return null;
	}
};

const latestUserMessage = (messages: Message[]): string | null => {
	for (let index = messages.length - 1; index >= 0; index--) {
		if (messages[index].role === "user") {
			return messages[index].content;
		}
	}
	return null;
};

/**
 * Asks the model whether the latest user message needs a web search and, if so, for standalone search queries
 * (resolving references to earlier messages). Uses Ollama's structured output so even small models reply with
 * parseable JSON. Never throws for a bad reply: without a usable plan it does not search (in "auto" mode) or
 * searches for the user's message as written (in "always" mode).
 */
const planWebSearch = async ({
	ollama,
	model,
	messages,
	mode,
	today,
	modelOptions,
	signal,
}: PlanWebSearchArgs): Promise<WebSearchPlan> => {
	const latest = latestUserMessage(messages);
	if (!latest?.trim()) {
		return { search: false, queries: [] };
	}
	const fallbackQuery = truncate(latest.replace(/\s+/g, " ").trim(), MAX_QUERY_LENGTH);

	const response = await logger("Ollama chat web search plan", () =>
		ollama.chat(
			{
				messages: [
					{ role: "system", content: buildPlannerPrompt(today) },
					{ role: "user", content: describeConversation(messages, latest) },
				],
				format: PLAN_SCHEMA,
				options: { ...modelOptions, temperature: 0 },
			},
			model,
			{ signal },
		),
	);

	const plan = response.ok ? parsePlan(response.response.message.content ?? "") : null;
	if (!plan) {
		console.warn(JSON.stringify({ action_name: "Web search plan unreadable", mode }));
		return mode === "always" ? { search: true, queries: [fallbackQuery] } : { search: false, queries: [] };
	}

	const search = plan.search || mode === "always";
	if (!search) {
		return { search: false, queries: [] };
	}
	return { search: true, queries: plan.queries.length ? plan.queries : [fallbackQuery] };
};

export { planWebSearch, parsePlan, buildPlannerPrompt, latestUserMessage, type WebSearchPlan };
