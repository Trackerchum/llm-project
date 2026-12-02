import { extractBalancedObject } from "./extractBalancedObject";

/** Best-effort extraction of an "arguments"/"parameters"/"args" object from malformed JSON-ish text. */
const parseLooseArgumentsFromContent = (content: string): Record<string, unknown> => {
	const keyPattern = /"(arguments|parameters|args)"\s*:\s*/i;
	const keyMatch = keyPattern.exec(content);
	if (!keyMatch) {
		return {};
	}

	let cursor = keyMatch.index + keyMatch[0].length;
	while (cursor < content.length && /\s/.test(content[cursor])) {
		cursor++;
	}

	if (content[cursor] === "[") {
		cursor++;
		while (cursor < content.length && /\s/.test(content[cursor])) {
			cursor++;
		}
	}

	const objectSlice = extractBalancedObject(content, cursor);
	if (!objectSlice) {
		return {};
	}

	try {
		const parsed = JSON.parse(objectSlice);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
	} catch {
		return {};
	}

	return {};
};

export { parseLooseArgumentsFromContent };
