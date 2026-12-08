import { Message, WebSearchRecord } from "../../contracts";
import { RetrievedContext } from "../../rag";
import { citedSourceIds } from "./citeSources";

/** Characters of passage text kept per source, and in all, when a search is stored with its message. */
const MAX_CHARS_PER_SOURCE = 600;
const MAX_CHARS_PER_RECORD = 1500;

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * What to keep of a search once it has been answered: the sources the answer cited (all of them if it cited none)
 * and the start of their passages, within a small budget.
 */
const recordSearch = (context: RetrievedContext, answer: string, searchedOn: string): WebSearchRecord | undefined => {
	const cited = citedSourceIds(answer, context.sources);
	const sources = cited.length ? context.sources.filter((source) => cited.includes(source.id)) : context.sources;
	if (!sources.length) {
		return undefined;
	}

	let budget = MAX_CHARS_PER_RECORD;
	const passages: WebSearchRecord["passages"] = [];
	for (const source of sources) {
		// Too little room left for a useful excerpt.
		if (budget < 100) {
			break;
		}
		const text = context.passages
			.filter((passage) => passage.sourceId === source.id)
			.map((passage) => passage.text)
			.join(" … ");
		const kept = shorten(text, Math.min(MAX_CHARS_PER_SOURCE, budget));
		passages.push({ sourceId: source.id, text: kept });
		budget -= kept.length;
	}
	if (!passages.length) {
		return undefined;
	}

	return {
		searchedOn,
		sources: sources
			.filter((source) => passages.some((passage) => passage.sourceId === source.id))
			.map(({ id, title, url }) => ({ id, title, url })),
		passages,
	};
};

/** A user message with the evidence its answer was based on, as the model sees it in later turns. */
const showRecord = (content: string, record: WebSearchRecord): string => {
	const sources = record.sources
		.map((source) => {
			const text = record.passages
				.filter((passage) => passage.sourceId === source.id)
				.map((passage) => passage.text)
				.join(" … ");
			return `[${source.id}] ${source.title}\nURL: ${source.url}\n${text}`;
		})
		.join("\n\n");
	return `${content}\n\n(Web search results the answer was based on, searched on ${record.searchedOn}:\n\n${sources})`;
};

/**
 * Rewrites, in place, every user message that carries a web search record into what the model should see (the
 * message followed by its evidence, without the record field, which is not part of Ollama's API). Returns a
 * function that puts the original messages back.
 *
 * Each message always renders the same way, so the conversation's prompt prefix stays the same from one request to
 * the next and Ollama's prompt cache keeps working.
 */
const showSearchRecords = (messages: Message[]): (() => void) => {
	const originals = new Map<number, Message>();
	messages.forEach((message, index) => {
		if (message.role === "user" && message.webSearch) {
			originals.set(index, message);
			const { webSearch, ...shown } = message;
			messages[index] = { ...shown, content: showRecord(message.content, webSearch) };
		}
	});
	return () => originals.forEach((message, index) => (messages[index] = message));
};

export { recordSearch, showRecord, showSearchRecords };
