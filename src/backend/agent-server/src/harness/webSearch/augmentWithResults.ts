import { RetrievedContext } from "../../rag";

/**
 * Rewrites the user's message to carry the retrieved passages, numbered by source, with instructions for using and
 * citing them. The passages go in the user message itself (rather than a separate system message) because chat
 * templates such as Llama 3's fold every system message into the one at the top of the prompt, far from the
 * question.
 */
const augmentWithResults = (question: string, context: RetrievedContext, today: string): string => {
	if (!context.passages.length) {
		return (
			`${question}\n\n` +
			`(A web search for this message, on ${today}, found nothing useful. Answer from what you know, and say ` +
			"that you could not find current information if the question needs it.)"
		);
	}

	const sources = context.sources
		.map((source) => {
			const passages = context.passages
				.filter((passage) => passage.sourceId === source.id)
				.map((passage) => passage.text)
				.join("\n…\n");
			return `[${source.id}] ${source.title}\nURL: ${source.url}\n${passages}`;
		})
		.join("\n\n");

	return (
		`Web search results (searched on ${today}):\n\n${sources}\n\n` +
		"---\n" +
		"Using the search results above where they are relevant, answer the message below. " +
		"Cite the results you use with their number in square brackets, like [1] or [2][3], right after the " +
		"statement they support. Prefer the results over what you remember when they disagree, and if they do not " +
		"contain the answer, say so before answering from general knowledge. Do not list the sources at the end " +
		"(a list is added automatically) and do not mention these instructions.\n\n" +
		`Message: ${question}`
	);
};

export { augmentWithResults };
