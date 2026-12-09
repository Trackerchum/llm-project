import { describe, expect, it, vi } from "vitest";
import { classifyPrefix, createDeltaGate } from "./deltaGate";

describe("classifyPrefix", () => {
	it.each([
		["", "undecided"],
		["  \n", "undecided"],
		["Hello", "release"],
		['{"name"', "hold"],
		["  [", "hold"],
		["`", "undecided"],
		["``", "undecided"],
		["```", "undecided"],
		["```json", "undecided"],
		["```json\n", "undecided"],
		['```json\n{"name"', "hold"],
		["```\n[", "hold"],
		["```python\nprint()", "release"],
		["```json\nhello", "release"],
		["`code` is", "release"],
	])("%j -> %s", (content, verdict) => {
		expect(classifyPrefix(content)).toBe(verdict);
	});
});

describe("createDeltaGate", () => {
	const makeStream = () => ({ delta: vi.fn(), discard: vi.fn() });

	it("passes prose through as it arrives", () => {
		const stream = makeStream();
		const gate = createDeltaGate(stream);

		gate.push("Hel");
		gate.push("lo");
		gate.flush();

		expect(stream.delta.mock.calls).toEqual([["Hel"], ["lo"]]);
	});

	it("waits until it can tell, then sends everything at once", () => {
		const stream = makeStream();
		const gate = createDeltaGate(stream);

		gate.push(" ");
		gate.push("`");
		expect(stream.delta).not.toHaveBeenCalled();
		gate.push("x`");
		expect(stream.delta.mock.calls).toEqual([[" `x`"]]);
	});

	it("holds possible tool-call JSON and releases it on flush", () => {
		const stream = makeStream();
		const gate = createDeltaGate(stream);

		gate.push('{"a"');
		gate.push(": 1}");
		expect(stream.delta).not.toHaveBeenCalled();

		gate.flush();
		expect(stream.delta.mock.calls).toEqual([['{"a": 1}']]);
	});

	it("drops held text silently on discard", () => {
		const stream = makeStream();
		const gate = createDeltaGate(stream);

		gate.push('{"name": "getDate"}');
		gate.discard();
		gate.flush();

		expect(stream.delta).not.toHaveBeenCalled();
		expect(stream.discard).not.toHaveBeenCalled();
	});

	it("retracts sent text on discard and starts over", () => {
		const stream = makeStream();
		const gate = createDeltaGate(stream);

		gate.push("Let me check.");
		gate.discard();
		gate.push("Done");

		expect(stream.discard).toHaveBeenCalledTimes(1);
		expect(stream.delta.mock.calls).toEqual([["Let me check."], ["Done"]]);
	});
});
