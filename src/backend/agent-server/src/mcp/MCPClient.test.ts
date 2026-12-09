import { beforeEach, describe, expect, it, vi } from "vitest";
import { MCPClient, MCP_SESSION_ID } from "./MCPClient";

const rpcResponse = (body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), { headers });

describe("MCPClient", () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		fetchMock.mockReset();
		global.fetch = fetchMock as unknown as typeof fetch;
	});

	it("initializes and returns the session id header", async () => {
		fetchMock.mockResolvedValue(
			rpcResponse({ jsonrpc: "2.0", id: "1", result: { ok: true } }, { [MCP_SESSION_ID]: "sess-1" }),
		);

		const result = await new MCPClient("http://mcp/mcp").initialize({ protocolVersion: "2024-11-05" });

		expect(result.sessionId).toBe("sess-1");
		expect("result" in result.response).toBe(true);
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ method: "initialize" });
	});

	it("sends extra headers and the session id on every call", async () => {
		fetchMock.mockResolvedValue(rpcResponse({ jsonrpc: "2.0", id: "1", result: { tools: [] } }));

		await new MCPClient("http://mcp/mcp", { authorization: "Bearer t" }).toolsList("sess-1");

		const headers = fetchMock.mock.calls[0][1].headers as Headers;
		expect(headers.get("authorization")).toBe("Bearer t");
		expect(headers.get(MCP_SESSION_ID)).toBe("sess-1");
		expect(headers.get("content-type")).toBe("application/json");
	});

	it("turns network failures into JSON-RPC errors instead of throwing", async () => {
		fetchMock.mockRejectedValue(new Error("down"));

		const response = await new MCPClient("http://mcp/mcp").callTool("s", { name: "x" });

		expect("error" in response && response.error.code).toBe(-32000);
	});

	it("turns non JSON-RPC bodies into JSON-RPC errors", async () => {
		fetchMock.mockResolvedValue(rpcResponse({ hello: "world" }));

		const response = await new MCPClient("http://mcp/mcp").toolsList("s");

		expect("error" in response && response.error.message).toContain("Unexpected response");
	});

	it("throws when the initialized notification is rejected", async () => {
		fetchMock.mockResolvedValue(new Response("", { status: 500 }));

		await expect(new MCPClient("http://mcp/mcp").sendInitialized("s")).rejects.toThrow(/initialized/);
	});
});
