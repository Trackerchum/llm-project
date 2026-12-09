import { describe, expect, it } from "vitest";
import {
	extractBalancedObject,
	normaliseToolCallArguments,
	parseLooseArgumentsFromContent,
	parsePseudoToolCallFromContent,
} from ".";

const tools = [{ function: { name: "getDate" } }, { function: { name: "searchWeb" } }];

describe("normaliseToolCallArguments", () => {
	it("returns plain objects unchanged", () => {
		expect(normaliseToolCallArguments({ a: 1 })).toEqual({ a: 1 });
	});

	it("uses the first object of an array", () => {
		expect(normaliseToolCallArguments(["x", null, { a: 1 }, { b: 2 }])).toEqual({ a: 1 });
	});

	it("falls back to an empty object", () => {
		expect(normaliseToolCallArguments(undefined)).toEqual({});
		expect(normaliseToolCallArguments("nope")).toEqual({});
		expect(normaliseToolCallArguments([1, 2])).toEqual({});
	});
});

describe("extractBalancedObject", () => {
	it("extracts nested objects", () => {
		const value = 'xx {"a": {"b": 1}} yy';
		expect(extractBalancedObject(value, 3)).toBe('{"a": {"b": 1}}');
	});

	it("ignores braces inside strings", () => {
		const value = '{"a": "}{\\"}"}';
		expect(extractBalancedObject(value, 0)).toBe(value);
	});

	it("returns null when not starting on a brace or unbalanced", () => {
		expect(extractBalancedObject("abc", 0)).toBeNull();
		expect(extractBalancedObject('{"a": 1', 0)).toBeNull();
	});
});

describe("parseLooseArgumentsFromContent", () => {
	it("reads arguments, parameters or args", () => {
		expect(parseLooseArgumentsFromContent('{"name":"x","arguments": {"q": "hi"}')).toEqual({ q: "hi" });
		expect(parseLooseArgumentsFromContent('{"parameters": [ {"q": 1} ]')).toEqual({ q: 1 });
		expect(parseLooseArgumentsFromContent('{"args":{"q":2}')).toEqual({ q: 2 });
	});

	it("returns an empty object when absent or invalid", () => {
		expect(parseLooseArgumentsFromContent("no args here")).toEqual({});
		expect(parseLooseArgumentsFromContent('{"arguments": {oops}')).toEqual({});
	});
});

describe("parsePseudoToolCallFromContent", () => {
	it("ignores empty content and ordinary text", () => {
		expect(parsePseudoToolCallFromContent(undefined, tools)).toEqual({
			toolCalls: [],
			unknownToolNames: [],
			isPseudoToolCallPayload: false,
		});
		expect(parsePseudoToolCallFromContent("   ", tools).isPseudoToolCallPayload).toBe(false);
		expect(parsePseudoToolCallFromContent("Hello there!", tools).isPseudoToolCallPayload).toBe(false);
	});

	it("parses a JSON pseudo tool call", () => {
		const result = parsePseudoToolCallFromContent('{"name": "searchWeb", "parameters": {"query": "cats"}}', tools);
		expect(result.isPseudoToolCallPayload).toBe(true);
		expect(result.unknownToolNames).toEqual([]);
		expect(result.toolCalls).toHaveLength(1);
		expect(result.toolCalls[0].function).toEqual({ index: 0, name: "searchWeb", arguments: { query: "cats" } });
		expect(typeof result.toolCalls[0].id).toBe("string");
	});

	it("strips markdown code fences", () => {
		const content = '```json\n{"tool": "getDate", "args": {}}\n```';
		const result = parsePseudoToolCallFromContent(content, tools);
		expect(result.toolCalls.map((call) => call.function.name)).toEqual(["getDate"]);
	});

	it("parses arrays of calls", () => {
		const content = JSON.stringify([{ name: "getDate" }, { functionName: "searchWeb", arguments: { query: "x" } }]);
		const result = parsePseudoToolCallFromContent(content, tools);
		expect(result.toolCalls.map((call) => call.function.name)).toEqual(["getDate", "searchWeb"]);
	});

	it("reports unknown tool names", () => {
		const result = parsePseudoToolCallFromContent('{"name": "launchRocket", "parameters": {}}', tools);
		expect(result.toolCalls).toEqual([]);
		expect(result.unknownToolNames).toEqual(["launchRocket"]);
		expect(result.isPseudoToolCallPayload).toBe(true);
	});

	it("falls back to loose parsing for malformed JSON", () => {
		const content = 'Sure! {"name": "searchWeb", "arguments": {"query": "best pizza"} trailing';
		const result = parsePseudoToolCallFromContent(content, tools);
		expect(result.isPseudoToolCallPayload).toBe(true);
		expect(result.toolCalls[0].function.name).toBe("searchWeb");
		expect(result.toolCalls[0].function.arguments).toEqual({ query: "best pizza" });
	});

	it("loosely reports unknown tools in malformed JSON", () => {
		const result = parsePseudoToolCallFromContent('oops {"name": "nope", ', tools);
		expect(result.unknownToolNames).toEqual(["nope"]);
		expect(result.isPseudoToolCallPayload).toBe(true);
	});

	it("does not treat JSON without a tool name as a pseudo tool call", () => {
		expect(parsePseudoToolCallFromContent('{"foo": "bar"}', tools).isPseudoToolCallPayload).toBe(false);
	});
});
