type ServerSentEvent = { event: string; data: string };

/**
 * Reads a `text/event-stream` body, calling `onEvent` for each event as it arrives. Only the `event` and `data`
 * fields are used; an event without an `event` field is a "message".
 */
const readServerSentEvents = async (
	body: ReadableStream<Uint8Array>,
	onEvent: (event: ServerSentEvent) => void,
): Promise<void> => {
	const decoder = new TextDecoder();
	let buffer = "";

	const dispatch = (block: string) => {
		let event = "message";
		const data: string[] = [];
		for (const line of block.split("\n")) {
			if (line.startsWith("event:")) {
				event = line.slice(6).trim();
			} else if (line.startsWith("data:")) {
				data.push(line.slice(5).replace(/^ /, ""));
			}
		}
		if (data.length) {
			onEvent({ event, data: data.join("\n") });
		}
	};

	const reader = body.getReader();
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, "\n");
			let boundary = buffer.indexOf("\n\n");
			while (boundary !== -1) {
				dispatch(buffer.slice(0, boundary));
				buffer = buffer.slice(boundary + 2);
				boundary = buffer.indexOf("\n\n");
			}
		}
		buffer += decoder.decode();
		if (buffer.trim()) {
			dispatch(buffer);
		}
	} finally {
		reader.releaseLock();
	}
};

export { readServerSentEvents, type ServerSentEvent };
