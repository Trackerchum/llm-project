/**
 * Reads a newline-delimited JSON body, calling `onValue` with each parsed line in order. Blank lines are skipped.
 * Rejects if a line is not valid JSON or the body fails.
 *
 * A copy of the agent server's `ollama/readNdjson.ts`: the agent server is self-contained (see README), so the two
 * cannot share it. `.dry-ts.json` leaves this file out of the duplicate check.
 */
const readNdjson = async (body: ReadableStream<Uint8Array>, onValue: (value: unknown) => void): Promise<void> => {
	const decoder = new TextDecoder();
	let buffer = "";

	const flushLines = (final: boolean) => {
		const lines = buffer.split("\n");
		buffer = final ? "" : (lines.pop() ?? "");
		for (const line of lines) {
			if (line.trim()) {
				onValue(JSON.parse(line));
			}
		}
	};

	const reader = body.getReader();
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			buffer += decoder.decode(value, { stream: true });
			flushLines(false);
		}
		buffer += decoder.decode();
		flushLines(true);
	} finally {
		reader.releaseLock();
	}
};

export { readNdjson };
