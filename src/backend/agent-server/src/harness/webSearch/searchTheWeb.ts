import { AgentRunProgressEvent, Message, WebSearchMode } from "../../contracts";
import { OllamaClient, OllamaModelOptions, OllamaTool } from "../../ollama";
import { RetrievedContext, WebRetriever } from "../../rag";
import { augmentWithResults } from "./augmentWithResults";
import { lastUserIndex, planWebSearch } from "./planWebSearch";

type SearchTheWebArgs = {
	ollama: Pick<OllamaClient, "chat">;
	model: string;
	/** The conversation as the model will see it, ending with the user message to answer. */
	messages: Message[];
	/** The tools the model will be offered (the planner sends them too, to share the answer's prompt prefix). */
	tools: OllamaTool[];
	mode: WebSearchMode;
	retriever?: WebRetriever;
	modelOptions?: OllamaModelOptions;
	onEvent?: (event: AgentRunProgressEvent) => void;
	signal?: AbortSignal;
	now?: Date;
};

type WebSearchOutcome = {
	/** The latest user message rewritten to carry the search results, to show the model in its place. */
	augmentedQuestion: string;
	/** What the search found (the sources are numbered as the model saw them). */
	context: RetrievedContext;
	/** The date the model was told the search ran on. */
	searchedOn: string;
};

const formatToday = (now: Date) =>
	now.toLocaleDateString("en-GB", {
		weekday: "long",
		day: "numeric",
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	});

/**
 * Retrieval step of a run, before the model answers: decides whether the latest user message needs a web search,
 * runs it, and returns the message rewritten to include the most relevant passages. Returns null when there is
 * nothing to add (search off or not needed). A failed search is not an error: the model is told it found nothing.
 */
const searchTheWeb = async ({
	ollama,
	model,
	messages,
	tools,
	mode,
	retriever,
	modelOptions,
	onEvent,
	signal,
	now = new Date(),
}: SearchTheWebArgs): Promise<WebSearchOutcome | null> => {
	const question = messages[lastUserIndex(messages)]?.content;
	if (mode === "off" || !retriever || !question) {
		return null;
	}

	const today = formatToday(now);
	const plan = await planWebSearch({ ollama, model, messages, tools, mode, today, modelOptions, signal });
	if (!plan.search) {
		return null;
	}

	onEvent?.({ type: "web_search", queries: plan.queries });
	let context: RetrievedContext;
	try {
		context = await retriever.retrieve(plan.queries, question, signal);
	} catch (error) {
		signal?.throwIfAborted();
		console.error(
			JSON.stringify({ action_name: "Web search failed", reason: String((error as Error)?.message ?? error) }),
		);
		context = { queries: plan.queries, sources: [], passages: [] };
	}
	onEvent?.({
		type: "web_search_result",
		ok: context.sources.length > 0,
		sources: context.sources.map(({ title, url }) => ({ title, url })),
	});

	return { augmentedQuestion: augmentWithResults(question, context, today), context, searchedOn: today };
};

export { searchTheWeb, formatToday, type WebSearchOutcome };
