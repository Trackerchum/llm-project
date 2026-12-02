/** Receives the streamed text of the assistant's answer. */
type TurnStream = {
	delta: (content: string) => void;
	/** The text streamed so far was not the answer (the model called a tool instead). */
	discard: () => void;
};

type Verdict = "hold" | "release" | "undecided";

/**
 * Could text starting with `content` be a tool call written as plain JSON (which the harness converts into a real
 * tool call, see pseudoToolCalls)? Such text must not reach the user, so it is held back until the turn ends.
 */
const classifyPrefix = (content: string): Verdict => {
	const text = content.trimStart();
	if (!text) {
		return "undecided";
	}
	if (text[0] === "{" || text[0] === "[") {
		return "hold";
	}
	if ("```".startsWith(text)) {
		return "undecided";
	}
	if (!text.startsWith("```")) {
		return "release";
	}

	// A fenced block: hold it only if it is (untagged or) JSON whose body starts like an object or array.
	const afterFence = text.slice(3);
	const newline = afterFence.indexOf("\n");
	if (newline === -1) {
		return afterFence.length > 16 ? "release" : "undecided";
	}
	const language = afterFence.slice(0, newline).trim().toLowerCase();
	if (language && language !== "json") {
		return "release";
	}
	const fenceBody = afterFence.slice(newline + 1).trimStart();
	if (!fenceBody) {
		return "undecided";
	}
	return fenceBody[0] === "{" || fenceBody[0] === "[" ? "hold" : "release";
};

/**
 * Sits between one model reply and a TurnStream. Text is passed through as it arrives unless it might be a pseudo
 * tool call, in which case it is held until the caller knows what the reply was and calls `flush` or `discard`.
 */
const createDeltaGate = (stream: TurnStream) => {
	let content = "";
	let released = 0;
	let verdict: Verdict = "undecided";

	const release = () => {
		if (released < content.length) {
			stream.delta(content.slice(released));
			released = content.length;
		}
	};

	return {
		push: (piece: string) => {
			content += piece;
			if (verdict === "undecided") {
				verdict = classifyPrefix(content);
			}
			if (verdict === "release") {
				release();
			}
		},
		/** The reply was the answer: send anything held back. */
		flush: release,
		/** The reply was not the answer: retract anything already sent. */
		discard: () => {
			if (released > 0) {
				stream.discard();
			}
			content = "";
			released = 0;
			verdict = "undecided";
		},
	};
};

type DeltaGate = ReturnType<typeof createDeltaGate>;

export { createDeltaGate, classifyPrefix, type DeltaGate, type TurnStream };
