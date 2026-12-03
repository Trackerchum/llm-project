/**
 * Hand-written notes on the models this project pulls by default (OLLAMA_MODELS in docker-compose.development.yml).
 * The facts (size, context window, capabilities...) come from Ollama, but Ollama has nothing like "what it's best
 * for", so that lives here. A model without an entry still shows its facts, with a link to its page on Ollama.
 *
 * Keyed by the model name exactly as Ollama lists it, tag included ("llama3.1:8b"). A name without a tag is the same
 * as ":latest".
 */
export type ModelDescription = {
	/** One or two sentences on what the model is. */
	summary: string;
	bestFor: string;
	/** Its weak points, and what it needs to run well. */
	tradeOffs: string;
	/** When its training data ends, so what it can't know about. */
	knowledgeCutoff?: string;
};

const modelDescriptions: Record<string, ModelDescription> = {
	"llama3.2:1b": {
		summary:
			"Meta's Llama 3.2 at 1 billion parameters: a very small model made to run on modest hardware such as laptops and phones.",
		bestFor:
			"Quick, simple questions, summarising or rewriting a piece of text, and following short instructions. The fastest model here, and fine without a GPU.",
		tradeOffs:
			"Its small size shows: weaker reasoning, more made-up facts, and less reliable at deciding when and how to use tools. Officially supports English, German, French, Italian, Portuguese, Hindi, Spanish and Thai.",
		knowledgeCutoff: "December 2023",
	},
	"llama3.1:8b": {
		summary: "Meta's Llama 3.1 at 8 billion parameters: a capable general-purpose model.",
		bestFor:
			"Everyday chat, longer or multi-step questions, writing, basic coding and tasks that use tools. Gives noticeably better answers than the 1B model.",
		tradeOffs:
			"Slower, and needs around 5 GB of free memory, ideally on a GPU: on a CPU alone, replies can take a while. Officially supports English, German, French, Italian, Portuguese, Hindi, Spanish and Thai.",
		knowledgeCutoff: "December 2023",
	},
};

const findModelDescription = (modelName: string): ModelDescription | undefined => {
	const withoutLatest = modelName.replace(/:latest$/, "");
	return (
		modelDescriptions[modelName] ?? modelDescriptions[withoutLatest] ?? modelDescriptions[`${withoutLatest}:latest`]
	);
};

export { findModelDescription };
