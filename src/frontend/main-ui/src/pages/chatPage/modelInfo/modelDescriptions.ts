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
	"lfm3:1.7b": {
		summary:
			"Liquid AI's LFM3 at 1.7 billion parameters: a very small model built for running agents locally, with a 256K-token context window.",
		bestFor:
			"Quick questions, short instructions, summarising or rewriting text, and simple tasks that call a tool. The fastest model here: about a 1 GB download, and fine without a GPU.",
		tradeOffs:
			"Its small size shows: not recommended for coding or complex multi-step reasoning, and more likely to get facts wrong. Supports English, Arabic, Chinese, French, German, Italian, Japanese, Korean, Portuguese, Spanish, Vietnamese, Thai, Indonesian, Hindi, Russian and Polish.",
	},
	"nemotron-3.5-bolt:e4b": {
		summary:
			"NVIDIA's Nemotron 3.5 Bolt E4B: a compact model post-trained from Google's Gemma 4 E4B, with 8 billion parameters that run with the cost of about 4 billion.",
		bestFor:
			"Everyday chat, following instructions, and multi-step questions that use tools such as web search. A good balance of speed and answer quality.",
		tradeOffs:
			"Needs around 8 GB of free memory, ideally on a GPU: on a CPU alone, replies can take a while. Noticeably weaker than the large model on hard reasoning and coding.",
	},
	"qwen3.8:27b": {
		summary:
			"Qwen3.8 at 27 billion parameters: the largest and most capable model here, from Alibaba's Qwen family, with a 256K-token context window.",
		bestFor:
			"Hard or long questions, coding, research and multi-step tasks that use tools, where answer quality matters more than speed.",
		tradeOffs:
			"An 18 GB download that needs around 20 GB of free memory, such as a 24 GB GPU or a Mac with 32 GB, to run well. On smaller machines, or on a CPU alone, it is very slow or won't load.",
	},
};

const findModelDescription = (modelName: string): ModelDescription | undefined => {
	const withoutLatest = modelName.replace(/:latest$/, "");
	return (
		modelDescriptions[modelName] ?? modelDescriptions[withoutLatest] ?? modelDescriptions[`${withoutLatest}:latest`]
	);
};

export { findModelDescription };
