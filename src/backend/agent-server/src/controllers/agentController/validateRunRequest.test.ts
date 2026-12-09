import { describe, expect, it } from "vitest";
import { validateRunRequest } from "./validateRunRequest";

const valid = { model: " llama ", messages: [{ role: "user", content: "hi" }] };

const errorOf = (body: unknown) => {
	const result = validateRunRequest(body);
	return result.ok === false ? result.error : null;
};

describe("validateRunRequest", () => {
	it("accepts a minimal request and trims the model", () => {
		const result = validateRunRequest(valid);
		expect(result).toEqual({
			ok: true,
			value: { model: "llama", messages: valid.messages, mcpServers: undefined },
		});
	});

	it("accepts user messages with a web search record and rejects malformed records", () => {
		const webSearch = {
			searchedOn: "today",
			sources: [{ id: 1, title: "T", url: "https://t.com" }],
			passages: [{ sourceId: 1, text: "text" }],
		};
		expect(validateRunRequest({ ...valid, messages: [{ role: "user", content: "q", webSearch }] }).ok).toBe(true);
		expect(errorOf({ ...valid, messages: [{ role: "user", content: "q", webSearch: { sources: "x" } }] })).toBe(
			"messages[0].webSearch is invalid.",
		);
	});

	it("accepts user messages with base64 images and rejects anything else", () => {
		const withImages = (images: unknown) => ({ ...valid, messages: [{ role: "user", content: "q", images }] });
		expect(validateRunRequest(withImages(["aW1hZ2U=", "YWJj"])).ok).toBe(true);
		for (const images of ["aW1hZ2U=", [1], [""], ["data:image/png;base64,aW1hZ2U="], ["abc"]]) {
			expect(errorOf(withImages(images))).toBe("messages[0].images must be an array of base64-encoded images.");
		}
	});

	it("accepts a web search mode and rejects unknown ones", () => {
		expect(validateRunRequest({ ...valid, webSearch: "always" })).toMatchObject({
			ok: true,
			value: { webSearch: "always" },
		});
		expect(errorOf({ ...valid, webSearch: "sometimes" })).toBe("webSearch must be one of auto, always, off.");
	});

	it("accepts the context usage of the previous run and rejects a malformed one", () => {
		const contextUsage = {
			model: "m",
			tokens: 1200,
			messages: 3,
			contextWindow: 8192,
			compressAt: 0.6,
			estimated: false,
		};
		expect(validateRunRequest({ ...valid, contextUsage })).toMatchObject({ ok: true, value: { contextUsage } });
		for (const bad of [{ ...contextUsage, tokens: -1 }, { ...contextUsage, messages: "3" }, "full"]) {
			expect(errorOf({ ...valid, contextUsage: bad })).toBe("contextUsage is invalid.");
		}
	});

	it("accepts every message shape and MCP servers", () => {
		const result = validateRunRequest({
			model: "m",
			messages: [
				{ role: "system", content: "s" },
				{ role: "user", content: "u" },
				{
					role: "assistant",
					content: "",
					tool_calls: [{ id: "1", function: { name: "t", arguments: {} } }],
				},
				{ role: "tool", content: "r", tool_name: "t" },
			],
			mcpServers: [
				{ name: "a", url: "http://a/mcp", headers: { authorization: "x" } },
				{ name: "b", url: "https://b/mcp" },
			],
		});
		expect(result.ok).toBe(true);
	});

	it("fills in missing tool call ids from chats stored by older versions", () => {
		const result = validateRunRequest({
			model: "m",
			messages: [{ role: "assistant", content: "", tool_calls: [{ function: { name: "t", arguments: {} } }] }],
		});

		expect(result.ok).toBe(true);
		const message = result.ok ? result.value.messages[0] : undefined;
		expect(message?.role === "assistant" && typeof message.tool_calls?.[0].id).toBe("string");
	});

	it("rejects bad bodies and models", () => {
		expect(errorOf(null)).toBe("Invalid request body.");
		expect(errorOf([])).toBe("Invalid request body.");
		expect(errorOf({ ...valid, model: " " })).toMatch(/model/);
		expect(errorOf({ ...valid, model: 1 })).toMatch(/model/);
	});

	it("rejects bad messages", () => {
		expect(errorOf({ ...valid, messages: [] })).toMatch(/messages/);
		expect(errorOf({ ...valid, messages: "x" })).toMatch(/messages/);
		expect(errorOf({ ...valid, messages: [5] })).toMatch(/messages\[0\]/);
		expect(errorOf({ ...valid, messages: [{ role: "user" }] })).toMatch(/content/);
		expect(errorOf({ ...valid, messages: [{ role: "bot", content: "x" }] })).toMatch(/role/);
		expect(errorOf({ ...valid, messages: [{ role: "tool", content: "x" }] })).toMatch(/tool_name/);
		expect(errorOf({ ...valid, messages: [{ role: "assistant", content: "x", tool_calls: [{ id: 1 }] }] })).toMatch(
			/tool_calls/,
		);
	});

	it("enforces the MCP host allowlist when configured", () => {
		const body = (url: string) => ({ ...valid, mcpServers: [{ name: "a", url }] });
		const allowedMcpHosts = ["mcp-server:6001", "tools.internal"];
		const check = (url: string) => validateRunRequest(body(url), { allowedMcpHosts });

		expect(check("http://mcp-server:6001/mcp").ok).toBe(true);
		expect(check("https://tools.internal/mcp").ok).toBe(true);
		expect(check("https://tools.internal:8443/mcp").ok).toBe(true);

		for (const url of ["http://mcp-server:9999/mcp", "http://169.254.169.254/latest", "http://evil.example/mcp"]) {
			const result = check(url);
			expect(result.ok).toBe(false);
			expect(result.ok === false && result.error).toMatch(/not allowed/);
		}

		// No allowlist configured: any http(s) host is accepted.
		expect(validateRunRequest(body("http://anything.example/mcp")).ok).toBe(true);
	});

	it("rejects bad MCP server configs", () => {
		const withServers = (mcpServers: unknown) => errorOf({ ...valid, mcpServers });
		expect(withServers("x")).toMatch(/array/);
		expect(withServers([null])).toMatch(/mcpServers\[0\]/);
		expect(withServers([{ url: "http://a" }])).toMatch(/name/);
		expect(withServers([{ name: "a", url: "not a url" }])).toMatch(/url/);
		expect(withServers([{ name: "a", url: "ftp://a" }])).toMatch(/http/);
		expect(withServers([{ name: "a", url: "http://a", headers: { x: 1 } }])).toMatch(/headers/);
		expect(
			withServers([
				{ name: "a", url: "http://a" },
				{ name: "a", url: "http://b" },
			]),
		).toMatch(/duplicated/);
	});
});
