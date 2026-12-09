import { describe, expect, it, vi } from "vitest";
import { McpServerConfig } from "../contracts";
import { MCPClient } from "../mcp";
import { createMcpToolbox } from "./mcpToolbox";

type FakeOptions = {
	initializeError?: boolean;
	noSessionId?: boolean;
	tools?: { name: string }[];
	callResult?: unknown;
};

const makeClient = (options: FakeOptions = {}) => {
	const client = {
		initialize: vi.fn(async (): Promise<{ response: unknown; sessionId: string | null }> => {
			if (options.initializeError) {
				return {
					response: { jsonrpc: "2.0", id: "1", error: { code: -32000, message: "nope" } },
					sessionId: null,
				};
			}
			return {
				response: { jsonrpc: "2.0", id: "1", result: {} },
				sessionId: options.noSessionId ? null : "sess",
			};
		}),
		sendInitialized: vi.fn(async () => {}),
		toolsList: vi.fn(async () => ({ jsonrpc: "2.0", id: "2", result: { tools: options.tools ?? [] } })),
		callTool: vi.fn(async () => options.callResult ?? { jsonrpc: "2.0", id: "3", result: { content: [] } }),
		closeSession: vi.fn(async () => {}),
	};
	return client as unknown as MCPClient & typeof client;
};

const config = (name: string): McpServerConfig => ({
	name,
	url: `http://${name}/mcp`,
	headers: { authorization: "x" },
});

describe("createMcpToolbox", () => {
	it("connects to every server and merges their tools", async () => {
		const clients: Record<string, ReturnType<typeof makeClient>> = {
			one: makeClient({ tools: [{ name: "a" }] }),
			two: makeClient({ tools: [{ name: "b" }] }),
		};

		const toolbox = await createMcpToolbox([config("one"), config("two")], (c) => clients[c.name]);

		expect(toolbox.tools.map((tool) => tool.name)).toEqual(["a", "b"]);
		expect(clients.one.sendInitialized).toHaveBeenCalledWith("sess");

		await toolbox.close();
		expect(clients.one.closeSession).toHaveBeenCalledWith("sess");
		expect(clients.two.closeSession).toHaveBeenCalledWith("sess");
	});

	it("routes calls to the owning server using the original tool name", async () => {
		const one = makeClient({ tools: [{ name: "search" }] });
		const two = makeClient({
			tools: [{ name: "search" }],
			callResult: { jsonrpc: "2.0", id: "3", result: { content: [{ type: "text", text: "found" }] } },
		});
		const clients = { one, two } as Record<string, ReturnType<typeof makeClient>>;

		const toolbox = await createMcpToolbox([config("one"), config("two")], (c) => clients[c.name]);
		const outcome = await toolbox.callTool("two__search", { q: "x" });

		expect(outcome).toEqual({ ok: true, content: "found" });
		expect(two.callTool).toHaveBeenCalledWith("sess", { name: "search", arguments: { q: "x" } });
		expect(one.callTool).not.toHaveBeenCalled();
	});

	it("reports unknown tools, JSON-RPC errors and tool errors without throwing", async () => {
		const client = makeClient({ tools: [{ name: "a" }] });
		const toolbox = await createMcpToolbox([config("one")], () => client);

		await expect(toolbox.callTool("missing", {})).resolves.toMatchObject({ ok: false });

		client.callTool.mockResolvedValueOnce({ jsonrpc: "2.0", id: "3", error: { code: -1, message: "bad" } });
		await expect(toolbox.callTool("a", {})).resolves.toEqual({
			ok: false,
			content: 'Error: tool "a" failed: bad',
		});

		client.callTool.mockResolvedValueOnce({
			jsonrpc: "2.0",
			id: "3",
			result: { isError: true, content: [{ type: "text", text: "kaboom" }] },
		});
		await expect(toolbox.callTool("a", {})).resolves.toEqual({
			ok: false,
			content: 'Error: tool "a" failed: kaboom',
		});
	});

	it("falls back to the raw result when there is no text content", async () => {
		const client = makeClient({
			tools: [{ name: "a" }],
			callResult: { jsonrpc: "2.0", id: "3", result: { structured: 1 } },
		});
		const toolbox = await createMcpToolbox([config("one")], () => client);

		await expect(toolbox.callTool("a", {})).resolves.toEqual({ ok: true, content: '{"structured":1}' });
	});

	it("fails fast with a 502 and closes the sessions that were opened", async () => {
		const good = makeClient();
		const bad = makeClient({ initializeError: true });
		const clients = { good, bad } as Record<string, ReturnType<typeof makeClient>>;

		await expect(createMcpToolbox([config("good"), config("bad")], (c) => clients[c.name])).rejects.toMatchObject({
			statusCode: 502,
			message: expect.stringContaining('"bad"'),
		});
		expect(good.closeSession).toHaveBeenCalledWith("sess");
	});

	it("fails when the server returns no session id", async () => {
		await expect(createMcpToolbox([config("one")], () => makeClient({ noSessionId: true }))).rejects.toMatchObject({
			statusCode: 502,
		});
	});

	it("turns thrown connection errors into a 502 and closes the session", async () => {
		const client = makeClient();
		client.sendInitialized.mockRejectedValueOnce(new Error("socket hang up"));

		await expect(createMcpToolbox([config("one")], () => client)).rejects.toMatchObject({ statusCode: 502 });
		expect(client.closeSession).toHaveBeenCalledWith("sess");
	});
});
