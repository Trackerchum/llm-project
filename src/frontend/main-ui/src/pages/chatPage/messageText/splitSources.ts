/** A web page the assistant listed as a source under its answer. */
export type MessageSource = {
	id: number;
	title: string;
	url: string;
	/** The site the link goes to, such as "esquire.com", so the reader can see where it leads. */
	site: string;
};

export type SplitMessage = {
	/** The answer without its source list. */
	body: string;
	sources: MessageSource[];
};

/** The agent server appends this heading, then one "[n] Title - URL" line per source, to web search answers. */
const sourcesHeading = "\n\nSources:\n";
/** The title may itself contain " - ", so the URL is whatever follows the last " - " before an http(s) address. */
const sourceLine = /^\[(\d+)\] (.*) - (https?:\/\/\S+)$/;

const siteOf = (url: string): string | undefined => {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return undefined;
	}
};

/**
 * Splits the source list the agent server appends to an answer off it, so the sources can be shown as links. Text
 * that does not end in a well-formed source list (such as an answer that only mentions "Sources:") comes back
 * whole, with no sources.
 */
export const splitSources = (text: string): SplitMessage => {
	const whole = { body: text, sources: [] };
	const start = text.lastIndexOf(sourcesHeading);
	if (start === -1) {
		return whole;
	}

	const list = text.slice(start + sourcesHeading.length);
	const lines = list.trimEnd().split("\n");
	const sources: MessageSource[] = [];
	for (const line of lines) {
		const match = sourceLine.exec(line.trim());
		const site = match && siteOf(match[3]);
		if (!match || !site) {
			return whole;
		}
		sources.push({ id: Number(match[1]), title: match[2].trim() || site, url: match[3], site });
	}

	return { body: text.slice(0, start), sources };
};
