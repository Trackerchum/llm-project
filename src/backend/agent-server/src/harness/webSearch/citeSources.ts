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
 * The list of sources to append to an answer: the sources it cites, or every source handed to the model if it
 * cited none (small models often forget to). Empty if there were no sources.
 */
const formatSourceList = (answer: string, sources: Source[]): string => {
	if (!sources.length) {
		return "";
	}
	const cited = citedSourceIds(answer, sources);
	const listed = cited.length ? sources.filter((source) => cited.includes(source.id)) : sources;
	return `\n\nSources:\n${listed.map((source) => `[${source.id}] ${source.title} - ${source.url}`).join("\n")}`;
};

export { citedSourceIds, formatSourceList };
