import { Message } from "../../contracts";
import { log, measure } from "../../telemetry";
import { OllamaClient, OllamaModelOptions, OllamaTool } from "../../ollama";
import { extractBalancedObject } from "../pseudoToolCalls";

type WebSearchPlan = { search: boolean; queries: string[] };

type PlanWebSearchArgs = {
	ollama: Pick<OllamaClient, "chat">;
	model: string;
	/** The conversation as the model will see it (system prompt first), ending with the user message to answer. */
	messages: Message[];
	/** The tools the model will be offered for its answer. Sent here too so both requests share a prompt prefix. */
	tools: OllamaTool[];
	/** "always" searches even if the model thinks it is unnecessary (the model still writes the queries). */
	mode: "auto" | "always";
	today: string;
	modelOptions?: OllamaModelOptions;
	signal?: AbortSignal;
};

const MAX_QUERIES = 3;
const MAX_QUERY_LENGTH = 200;

const PLAN_SCHEMA = {
	type: "object",
	properties: {
		search: { type: "boolean" },
		queries: { type: "array", items: { type: "string" } },
	},
	required: ["search", "queries"],
};

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/**
 * Replaces the latest user message: asks for a search plan for it instead of an answer. Kept short on purpose: the
 * model reads it on every message, and on a CPU every token of it adds noticeable delay.
 */
const buildPlannerRequest = (today: string, latest: string, imageCount = 0) =>
	[
		`Do not answer the message below yet. Decide if answering it needs a web search. Today is ${today}.`,
		"Search for: recent or changing facts (news, prices, releases, versions, results, weather, ages, who holds a " +
			"role), specific people, products, companies or places, and requests to look something up or give sources.",
		"Do not search for: small talk, opinions, creative writing, maths, code, text from this conversation, or " +
			"stable general knowledge.",
		`Queries: at most ${MAX_QUERIES}, short, each understandable without the conversation (names instead of "he", ` +
			'"it", "that"), with the year if about something recent.',
		'Reply with JSON only: {"search": true, "queries": ["..."]} or {"search": false, "queries": []}',
		`Message: ${truncate(latest, 4000)}`,
		...(imageCount
			? [
					`(The message comes with ${imageCount === 1 ? "an image" : `${imageCount} images`}, not shown here. ` +
						"Reading, counting or describing what is in an image does not need a search.)",
				]
			: []),
	].join("\n");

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
					// Small models sometimes emit fragments such as a bare year as a query of its own.
					.filter((query) => /[a-z]{2}/i.test(query))
			: [];
		return { search, queries: [...new Set(queries)].slice(0, MAX_QUERIES) };
	} catch {
		return null;
	}
};

/** The index of the latest user message, or -1. */
const lastUserIndex = (messages: Message[]): number => {
	for (let index = messages.length - 1; index >= 0; index--) {
		if (messages[index].role === "user") {
			return index;
		}
	}
	return -1;
};

/**
 * Asks the model whether the latest user message needs a web search and, if so, for standalone search queries
 * (resolving references to earlier messages). Uses Ollama's structured output so the reply is parseable JSON.
 * Never throws for a bad reply: without a usable plan it does not search (in "auto" mode) or searches for the
 * user's message as written (in "always" mode).
 *
 * The request is the conversation exactly as the answer request will send it (same system prompt, history, tools
 * and model options), with only the latest message swapped for the planning instructions. Ollama reuses the
 * evaluated prompt prefix between consecutive requests, so planning costs little more than reading the latest
 * message, and the answer request then reuses the same prefix. A planner with its own prompt would make Ollama
 * re-read the whole conversation for every answer.
 */
const planWebSearch = async ({
	ollama,
	model,
	messages,
	tools,
	mode,
	today,
	modelOptions,
	signal,
}: PlanWebSearchArgs): Promise<WebSearchPlan> => {
	const latestIndex = lastUserIndex(messages);
	const latestMessage = latestIndex === -1 ? undefined : messages[latestIndex];
	const latest = latestMessage?.content ?? "";
	// The planner is told about the latest message's images but not shown them: the model would have to read them
	// twice, once to plan and again to answer, since they are in the one message the two requests do not share.
	const imageCount = latestMessage?.role === "user" ? (latestMessage.images?.length ?? 0) : 0;
	if (!latest.trim()) {
		return { search: false, queries: [] };
	}
	const fallbackQuery = truncate(latest.replace(/\s+/g, " ").trim(), MAX_QUERY_LENGTH);

	const response = await measure("Ollama chat web search plan", () =>
		ollama.chat(
			{
				messages: [
					...messages.slice(0, latestIndex),
					{ role: "user", content: buildPlannerRequest(today, latest, imageCount) },
				],
				tools,
				format: PLAN_SCHEMA,
				options: { ...modelOptions, temperature: 0 },
			},
			model,
			{ signal },
		),
	);

	const plan = response.ok ? parsePlan(response.response.message.content ?? "") : null;
	if (!plan) {
		log.warn("Web search plan unreadable", { mode });
		return mode === "always" ? { search: true, queries: [fallbackQuery] } : { search: false, queries: [] };
	}

	const search = plan.search || mode === "always";
	if (!search) {
		return { search: false, queries: [] };
	}
	return { search: true, queries: plan.queries.length ? plan.queries : [fallbackQuery] };
};

export { planWebSearch, parsePlan, buildPlannerRequest, lastUserIndex, type WebSearchPlan };
