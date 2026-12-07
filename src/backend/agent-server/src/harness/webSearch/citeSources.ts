import { Source } from "../../rag";

/** The ids of `sources` cited in `answer` as [n] (or [n, m]), in the order first cited. */
const citedSourceIds = (answer: string, sources: Source[]): number[] => {
	const known = new Set(sources.map((source) => source.id));
	const cited: number[] = [];
	for (const match of answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)) {
		for (const id of match[1].split(",").map((part) => parseInt(part, 10))) {
			if (known.has(id) && !cited.includes(id)) {
				cited.push(id);
			}
		}
	}
	return cited;
};

/**
 * The list of sources to append to an answer: every source handed to the model, cited or not, so the reader can see
 * everything the answer was based on. Empty if there were no sources.
 */
const formatSourceList = (sources: Source[]): string => {
	if (!sources.length) {
		return "";
	}
	return `\n\nSources:\n${sources.map((source) => `[${source.id}] ${source.title} - ${source.url}`).join("\n")}`;
};

export { citedSourceIds, formatSourceList };
