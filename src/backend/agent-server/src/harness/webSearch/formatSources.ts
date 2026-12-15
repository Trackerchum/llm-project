import { Passage, Source } from "../../rag";

/** The text of every passage from one source, in order, joined with `separator`. */
const sourceText = (passages: Passage[], sourceId: number, separator: string): string =>
	passages
		.filter((passage) => passage.sourceId === sourceId)
		.map((passage) => passage.text)
		.join(separator);

/** Search results as the model sees them: each source's number, title and URL, then its passages. */
const formatSources = (sources: Source[], passages: Passage[], separator: string): string =>
	sources
		.map(
			(source) =>
				`[${source.id}] ${source.title}\nURL: ${source.url}\n${sourceText(passages, source.id, separator)}`,
		)
		.join("\n\n");

export { formatSources, sourceText };
