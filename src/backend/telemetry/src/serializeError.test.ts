import { describe, expect, it } from "vitest";
import { isAbortError, serializeError } from "./serializeError";

describe("serializeError", () => {
	it("keeps an error's type, message, code, stack and cause", () => {
		const cause = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
		const error = Object.assign(new TypeError("fetch failed"), { cause });

		const serialized = serializeError(error);

		expect(serialized).toMatchObject({
			type: "TypeError",
			message: "fetch failed",
			cause: { type: "Error", message: "connect ECONNREFUSED", code: "ECONNREFUSED" },
		});
		expect(serialized.stack).toContain("fetch failed");
	});

	it("describes values that are not errors", () => {
		expect(serializeError("boom")).toEqual({ type: "string", message: "boom" });
		expect(serializeError({ status: 500 })).toEqual({ type: "object", message: '{"status":500}' });
	});

	it("stops following causes after a few levels", () => {
		const looped = new Error("outer");
		(looped as Error & { cause?: unknown }).cause = looped;

		let depth = 0;
		for (let level = serializeError(looped); level.cause; level = level.cause) {
			depth++;
		}
		expect(depth).toBe(3);
	});
});

describe("isAbortError", () => {
	it("recognises an aborted signal's reason", () => {
		const controller = new AbortController();
		controller.abort();
		expect(isAbortError(controller.signal.reason)).toBe(true);
		expect(isAbortError(new Error("nope"))).toBe(false);
		expect(isAbortError(undefined)).toBe(false);
	});
});
