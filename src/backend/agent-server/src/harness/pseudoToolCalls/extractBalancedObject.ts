/**
 * Returns the `{ ... }` slice of `value` that starts at `startIndex`, honouring nested braces and
 * string literals, or null when there is no balanced object at that position.
 */
const extractBalancedObject = (value: string, startIndex: number): string | null => {
	if (value[startIndex] !== "{") {
		return null;
	}

	let depth = 0;
	let inString = false;
	let isEscaped = false;

	for (let index = startIndex; index < value.length; index++) {
		const char = value[index];

		if (inString) {
			if (isEscaped) {
				isEscaped = false;
				continue;
			}

			if (char === "\\") {
				isEscaped = true;
				continue;
			}

			if (char === '"') {
				inString = false;
			}

			continue;
		}

		if (char === '"') {
			inString = true;
			continue;
		}

		if (char === "{") {
			depth++;
			continue;
		}

		if (char === "}") {
			depth--;
			if (depth === 0) {
				return value.slice(startIndex, index + 1);
			}
		}
	}

	return null;
};

export { extractBalancedObject };
