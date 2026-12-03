/**
 * The web search evidence an answer was based on, kept with the user message it answered (see Message). Holds only
 * the sources the answer cited and a shortened version of their passages, so stored chats grow slowly.
 */
type WebSearchRecord = {
	/** When the search ran, in the words the model was given (e.g. "Thursday, 3 December 2026"). */
	searchedOn: string;
	/** Numbered as they were for the answer, so its [n] citations still match. */
	sources: { id: number; title: string; url: string }[];
	passages: { sourceId: number; text: string }[];
};

export { type WebSearchRecord };
