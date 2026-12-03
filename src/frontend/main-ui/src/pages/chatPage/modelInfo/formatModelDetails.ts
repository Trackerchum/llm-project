const capabilityLabels: Record<string, string> = {
	completion: "Chat",
	tools: "Tool use",
	vision: "Image input",
	thinking: "Step-by-step reasoning",
	insert: "Code fill-in",
	embedding: "Embeddings (for search)",
};

const roundToSignificant = (value: number, digits: number) => Number(value.toPrecision(digits));

/** 8030261248 → "8.0 billion", 137000000 → "137 million". */
const formatParameterCount = (count: number): string =>
	count >= 1e9 ? `${(count / 1e9).toFixed(1)} billion` : `${Math.round(count / 1e6).toLocaleString()} million`;

/** 131072 → "128K tokens (about 98,000 words)". */
const formatContextLength = (tokens: number): string => {
	const size = tokens >= 1024 && tokens % 1024 === 0 ? `${tokens / 1024}K` : tokens.toLocaleString();
	// English averages roughly three quarters of a word per token.
	return `${size} tokens (about ${roundToSignificant(tokens * 0.75, 2).toLocaleString()} words)`;
};

/** In decimal units, as Ollama and download pages show them. */
const formatBytes = (bytes: number): string =>
	bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6)).toLocaleString()} MB`;

/** "Q4_K_M" → "Q4_K_M (4-bit, compressed)". Unknown schemes are shown as they are. */
const formatQuantization = (quantization: string): string => {
	const quantized = /^I?Q(\d+)/i.exec(quantization);
	if (quantized) {
		return `${quantization} (${quantized[1]}-bit, compressed)`;
	}
	const fullPrecision = /^B?F(16|32)$/i.exec(quantization);
	if (fullPrecision) {
		return `${quantization} (${fullPrecision[1]}-bit, uncompressed)`;
	}
	return quantization;
};

const formatCapabilities = (capabilities: string[]): string =>
	capabilities.map((capability) => capabilityLabels[capability] ?? capability).join(", ");

/**
 * Where to read more about a model, from its name: "llama3.1:8b" is in Ollama's library, "someone/model" is a
 * community model on ollama.com, and "hf.co/org/model" comes from Hugging Face. Undefined for other registries.
 */
const modelPageLink = (modelName: string): { url: string; site: string } | undefined => {
	// The tag follows the last ":", but a ":" before the last "/" would be a registry port.
	const tagStart = modelName.lastIndexOf(":");
	const path = tagStart > modelName.lastIndexOf("/") ? modelName.slice(0, tagStart) : modelName;
	const segments = path.split("/");

	if (segments[0] === "hf.co" || segments[0] === "huggingface.co") {
		return segments.length > 1
			? {
					url: `https://huggingface.co/${segments.slice(1).map(encodeURIComponent).join("/")}`,
					site: "Hugging Face",
				}
			: undefined;
	}
	if (segments[0] === "registry.ollama.ai" || segments[0] === "ollama.com") {
		segments.shift();
	} else if (segments.length > 1 && /[.:]/.test(segments[0])) {
		// Some other registry: no idea where its pages are.
		return undefined;
	}
	if (segments[0] === "library") {
		segments.shift();
	}
	if (segments.length === 0 || segments.some((segment) => !segment)) {
		return undefined;
	}

	const encoded = segments.map(encodeURIComponent).join("/");
	return {
		url: segments.length === 1 ? `https://ollama.com/library/${encoded}` : `https://ollama.com/${encoded}`,
		site: "Ollama",
	};
};

export {
	formatBytes,
	formatCapabilities,
	formatContextLength,
	formatParameterCount,
	formatQuantization,
	modelPageLink,
};
