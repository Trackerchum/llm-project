import { SerializedError } from "./types";

const MAX_CAUSE_DEPTH = 3;

const describe = (value: unknown): string => {
	if (typeof value === "string") {
		return value;
	}
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return String(value);
	}
};

/**
 * Turns anything thrown into plain fields. `JSON.stringify(new Error("x"))` is `{}`, so errors must go through this
 * before they are logged, or their message and stack are lost.
 */
export const serializeError = (error: unknown, depth = 0): SerializedError => {
	if (!(error instanceof Error)) {
		return { type: typeof error, message: describe(error) };
	}

	const { code, cause } = error as Error & { code?: unknown; cause?: unknown };
	return {
		type: error.name,
		message: error.message,
		...(typeof code === "string" ? { code } : {}),
		...(error.stack ? { stack: error.stack } : {}),
		...(cause !== undefined && depth < MAX_CAUSE_DEPTH ? { cause: serializeError(cause, depth + 1) } : {}),
	};
};

/** Whether `error` means the operation was cancelled (an AbortSignal fired), rather than that it failed. */
export const isAbortError = (error: unknown): boolean =>
	typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";
