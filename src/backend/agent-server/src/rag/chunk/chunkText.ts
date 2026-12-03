type ChunkOptions = {
	/** Chunks are packed up to about this many characters. */
	targetChars?: number;
	/** A chunk starts with the previous chunk's last sentence if that sentence is at most this long. */
	overlapChars?: number;
	/** Text beyond this many characters is ignored. */
	maxInputChars?: number;
};

/** A sentence (or a piece of an overlong one) and the paragraph it belongs to. */
type Unit = { text: string; paragraph: number };

/** Splits a paragraph into sentences, and any sentence longer than `max` into pieces of at most `max`. */
const splitParagraph = (paragraph: string, max: number): string[] => {
	if (paragraph.length <= max) {
		return [paragraph];
	}
	const sentences = paragraph.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g) ?? [paragraph];
	return sentences.flatMap((sentence) => {
		const trimmed = sentence.trim();
		const pieces: string[] = [];
		for (let start = 0; start < trimmed.length; start += max) {
			pieces.push(trimmed.slice(start, start + max));
		}
		return pieces;
	});
};

const separator = (previous: Unit | undefined, unit: Unit) =>
	!previous ? "" : previous.paragraph === unit.paragraph ? " " : "\n\n";

const join = (units: Unit[]) => units.map((unit, index) => separator(units[index - 1], unit) + unit.text).join("");

/**
 * Splits text into chunks of about `targetChars`, keeping paragraphs and sentences whole where possible. Consecutive
 * chunks overlap by one short sentence so a fact split across a boundary is still found in one piece.
 */
const chunkText = (text: string, options: ChunkOptions = {}): string[] => {
	const { targetChars = 700, overlapChars = 200, maxInputChars = 40_000 } = options;
	const units: Unit[] = text
		.slice(0, maxInputChars)
		.split(/\n\s*\n/)
		.map((paragraph) => paragraph.replace(/\s*\n\s*/g, "\n").trim())
		.filter(Boolean)
		.flatMap((paragraph, index) =>
			splitParagraph(paragraph, targetChars).map((sentence) => ({ text: sentence, paragraph: index })),
		);

	const chunks: string[] = [];
	let current: Unit[] = [];
	let length = 0;

	for (const unit of units) {
		const previous = current[current.length - 1];
		const added = separator(previous, unit).length + unit.text.length;
		if (previous && length + added > targetChars) {
			chunks.push(join(current));
			current = previous.text.length <= overlapChars && current.length > 1 ? [previous] : [];
			length = current.length ? previous.text.length : 0;
		}
		length += separator(current[current.length - 1], unit).length + unit.text.length;
		current.push(unit);
	}
	if (current.length) {
		chunks.push(join(current));
	}

	return chunks;
};

export { chunkText, type ChunkOptions };
