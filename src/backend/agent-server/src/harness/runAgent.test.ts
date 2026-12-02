import { Message } from "../contracts";
import { AgentError } from "./AgentError";
import { McpToolbox } from "./mcpToolbox";
import { runAgent } from "./runAgent";
import { SYSTEM_PROMPT } from "./systemPrompt";

type ModelMessage = {
	content?: string;
	tool_calls?: { id: string; function: { name: string; arguments: Record<string, unknown> } }[];
};

const assistant = (message: ModelMessage) => ({
	ok: true as const,
	response: { model: "m", created_at: "", message: { role: "assistant" as const, ...message } },
});

const toolCall = (name: string, args: Record<string, unknown> = {}) => ({
	id: `call-${name}`,
	function: { name, arguments: args },
});

const makeOllama = (...responses: unknown[]) => {
	const chat = jest.fn();
	responses.forEach((response) => chat.mockResolvedValueOnce(response));
	return { chat };
};

const makeToolbox = (tools: string[], callTool?: McpToolbox["callTool"]): McpToolbox => ({
	tools: tools.map((name) => ({ name, description: `${name} tool`, inputSchema: { type: "object" } })),
	callTool: callTool ?? jest.fn(async (name: string) => ({ ok: true, content: `${name} result` })),
	close: jest.fn(async () => {}),
});

const userMessage: Message = { role: "user", content: "hi" };
const mcpServers = [{ name: "tools", url: "http://mcp/mcp" }];

describe("runAgent", () => {
	it("answers directly and prepends the system prompt when there are no tool calls", async () => {
		const ollama = makeOllama(assistant({ content: "Hello!" }));

		const result = await runAgent({ model: "m", messages: [userMessage] }, { ollama });

		expect(result).toEqual({
			ok: true,
			response: "Hello!",
			messages: [
				{ role: "system", content: SYSTEM_PROMPT },
				userMessage,
				{ role: "assistant", content: "Hello!" },
			],
		});
		expect(ollama.chat.mock.calls[0][0].tools).toEqual([]);
		expect(ollama.chat.mock.calls[0][1]).toBe("m");
	});

	it("keeps an existing system message", async () => {
		const ollama = makeOllama(assistant({ content: "ok" }));
		const history: Message[] = [{ role: "system", content: "custom" }, userMessage];

		const result = await runAgent({ model: "m", messages: history }, { ollama });

		expect(result.messages.filter((message) => message.role === "system")).toEqual([
			{ role: "system", content: "custom" },
		]);
		expect(history).toHaveLength(2);
	});

	it("runs tool calls and feeds the results back to the model", async () => {
		const ollama = makeOllama(
			assistant({ content: "", tool_calls: [toolCall("getDate", { tz: "UTC" })] }),
			assistant({ content: "It is Monday." }),
		);
		const toolbox = makeToolbox(["getDate"]);

		const result = await runAgent(
			{ model: "m", messages: [userMessage], mcpServers },
			{ ollama, openToolbox: async () => toolbox },
		);

		expect(toolbox.callTool).toHaveBeenCalledWith("getDate", { tz: "UTC" });
		expect(result.response).toBe("It is Monday.");
		expect(result.messages.slice(2)).toEqual([
			{ role: "assistant", content: "", tool_calls: [toolCall("getDate", { tz: "UTC" })] },
			{ role: "tool", content: "getDate result", tool_name: "getDate" },
			{ role: "assistant", content: "It is Monday." },
		]);
		expect(ollama.chat.mock.calls[0][0].tools).toEqual([
			{
				type: "function",
				function: { name: "getDate", description: "getDate tool", parameters: { type: "object" } },
			},
		]);
		expect(toolbox.close).toHaveBeenCalledTimes(1);
	});

	it("runs parallel tool calls in order", async () => {
		const ollama = makeOllama(
			assistant({ tool_calls: [toolCall("a"), toolCall("b")] }),
			assistant({ content: "done" }),
		);
		const toolbox = makeToolbox(["a", "b"]);

		const result = await runAgent(
			{ model: "m", messages: [userMessage], mcpServers },
			{ ollama, openToolbox: async () => toolbox },
		);

		expect(result.messages.filter((message) => message.role === "tool")).toEqual([
			{ role: "tool", content: "a result", tool_name: "a" },
			{ role: "tool", content: "b result", tool_name: "b" },
		]);
	});

	it("passes tool failures to the model instead of failing the run", async () => {
		const ollama = makeOllama(assistant({ tool_calls: [toolCall("flaky")] }), assistant({ content: "Sorry." }));
		const toolbox = makeToolbox(["flaky"], async () => ({ ok: false, content: "Error: tool failed" }));

		const result = await runAgent(
			{ model: "m", messages: [userMessage], mcpServers },
			{ ollama, openToolbox: async () => toolbox },
		);

		expect(result.messages).toContainEqual({ role: "tool", content: "Error: tool failed", tool_name: "flaky" });
		expect(result.response).toBe("Sorry.");
	});

	it("converts a pseudo tool call for a known tool into a real one", async () => {
		const ollama = makeOllama(
			assistant({ content: '{"name": "getDate", "parameters": {"tz": "UTC"}}' }),
			assistant({ content: "Monday" }),
		);
		const toolbox = makeToolbox(["getDate"]);

		const result = await runAgent(
			{ model: "m", messages: [userMessage], mcpServers },
			{ ollama, openToolbox: async () => toolbox },
		);

		expect(toolbox.callTool).toHaveBeenCalledWith("getDate", { tz: "UTC" });
		const toolCallMessage = result.messages.find((message) => message.role === "assistant" && message.tool_calls);
		expect(toolCallMessage).toMatchObject({ role: "assistant", content: "" });
	});

	it("re-prompts once when the model hallucinates a tool", async () => {
		const ollama = makeOllama(
			assistant({ content: '{"name": "launchRocket", "parameters": {}}' }),
			assistant({ content: "I cannot do that." }),
		);

		const result = await runAgent({ model: "m", messages: [userMessage] }, { ollama });

		expect(ollama.chat).toHaveBeenCalledTimes(2);
		expect(result.response).toBe("I cannot do that.");
		expect(result.messages.slice(2).map((message) => message.role)).toEqual(["assistant", "user", "assistant"]);
		expect(result.messages[3]).toMatchObject({ role: "user" });
		expect((result.messages[3] as { content: string }).content).toContain("launchRocket");
	});

	it("withdraws tools and asks for an answer after the maximum number of tool rounds", async () => {
		const ollama = makeOllama(
			assistant({ tool_calls: [toolCall("loop")] }),
			assistant({ tool_calls: [toolCall("loop")] }),
			assistant({ content: "Final answer." }),
		);
		const toolbox = makeToolbox(["loop"]);

		const result = await runAgent(
			{ model: "m", messages: [userMessage], mcpServers },
			{ ollama, openToolbox: async () => toolbox, maxToolRounds: 2 },
		);

		expect(toolbox.callTool).toHaveBeenCalledTimes(2);
		expect(ollama.chat.mock.calls[0][0].tools).toHaveLength(1);
		expect(ollama.chat.mock.calls[2][0].tools).toEqual([]);
		expect(result.messages[result.messages.length - 2]).toEqual({
			role: "user",
			content: "Respond with only the information you currently have.",
		});
		expect(result.response).toBe("Final answer.");
	});

	it("does not call tools once they are withdrawn, even if the model still asks", async () => {
		const ollama = makeOllama(
			assistant({ tool_calls: [toolCall("loop")] }),
			assistant({ tool_calls: [toolCall("loop")] }),
		);
		const toolbox = makeToolbox(["loop"]);

		const result = await runAgent(
			{ model: "m", messages: [userMessage], mcpServers },
			{ ollama, openToolbox: async () => toolbox, maxToolRounds: 1 },
		);

		expect(toolbox.callTool).toHaveBeenCalledTimes(1);
		expect(result.response).toBe("");
	});

	it("throws an AgentError with the upstream status when Ollama fails, and still closes the toolbox", async () => {
		const ollama = makeOllama({ ok: false, error: "ollama_error", statusCode: 404, body: "model not found" });
		const toolbox = makeToolbox(["a"]);

		await expect(
			runAgent({ model: "m", messages: [userMessage], mcpServers }, { ollama, openToolbox: async () => toolbox }),
		).rejects.toMatchObject({ name: "AgentError", statusCode: 404, details: { body: "model not found" } });
		expect(toolbox.close).toHaveBeenCalledTimes(1);
		expect(new AgentError(500, "x")).toBeInstanceOf(Error);
	});

	describe("with onEvent (streaming)", () => {
		/** Each reply's content is streamed word by word through onDelta, like the real client does. */
		const makeStreamingOllama = (...replies: ModelMessage[]) => {
			const queue = [...replies];
			const chat = jest.fn(
				async (_chat: unknown, _model: string, options?: { onDelta?: (s: string) => void }) => {
					const reply = queue.shift()!;
					for (const piece of (reply.content ?? "").split(/(?<= )/)) {
						if (piece) {
							options?.onDelta?.(piece);
						}
					}
					return assistant(reply);
				},
			);
			return { chat };
		};

		it("streams the answer's text as it is generated", async () => {
			const ollama = makeStreamingOllama({ content: "It is Monday." });
			const onEvent = jest.fn();

			const result = await runAgent({ model: "m", messages: [userMessage] }, { ollama }, { onEvent });

			expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
				{ type: "delta", content: "It " },
				{ type: "delta", content: "is " },
				{ type: "delta", content: "Monday." },
			]);
			expect(result.response).toBe("It is Monday.");
		});

		it("reports tool calls, and retracts text the model wrote before calling a tool", async () => {
			const ollama = makeStreamingOllama(
				{ content: "Let me check.", tool_calls: [toolCall("getDate")] },
				{ content: "Monday" },
			);
			const toolbox = makeToolbox(["getDate"]);
			const onEvent = jest.fn();

			await runAgent(
				{ model: "m", messages: [userMessage], mcpServers },
				{ ollama, openToolbox: async () => toolbox },
				{ onEvent },
			);

			expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
				{ type: "delta", content: "Let " },
				{ type: "delta", content: "me " },
				{ type: "delta", content: "check." },
				{ type: "discard" },
				{ type: "tool_call", name: "getDate" },
				{ type: "tool_result", name: "getDate", ok: true },
				{ type: "delta", content: "Monday" },
			]);
		});

		it("never streams a pseudo tool call written as JSON", async () => {
			const ollama = makeStreamingOllama(
				{ content: '{"name": "getDate", "parameters": {}}' },
				{ content: "Monday" },
			);
			const toolbox = makeToolbox(["getDate"]);
			const onEvent = jest.fn();

			await runAgent(
				{ model: "m", messages: [userMessage], mcpServers },
				{ ollama, openToolbox: async () => toolbox },
				{ onEvent },
			);

			expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
				{ type: "tool_call", name: "getDate" },
				{ type: "tool_result", name: "getDate", ok: true },
				{ type: "delta", content: "Monday" },
			]);
		});

		it("streams a JSON answer once it is clear it is not a tool call", async () => {
			const ollama = makeStreamingOllama({ content: '{"answer": 42}' });
			const onEvent = jest.fn();

			await runAgent({ model: "m", messages: [userMessage] }, { ollama }, { onEvent });

			expect(onEvent.mock.calls.map(([event]) => event)).toEqual([{ type: "delta", content: '{"answer": 42}' }]);
		});

		it("does not stream a hallucinated tool call, only the recovered answer", async () => {
			const ollama = makeStreamingOllama({ content: '{"name": "launchRocket"}' }, { content: "I cannot." });
			const onEvent = jest.fn();

			await runAgent({ model: "m", messages: [userMessage] }, { ollama }, { onEvent });

			expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
				{ type: "delta", content: "I " },
				{ type: "delta", content: "cannot." },
			]);
		});

		it("stops when aborted, and still closes the toolbox", async () => {
			const abortController = new AbortController();
			const ollama = makeStreamingOllama({ tool_calls: [toolCall("slow")] }, { content: "never" });
			const toolbox = makeToolbox(["slow"], async () => {
				abortController.abort();
				return { ok: true, content: "late" };
			});

			await expect(
				runAgent(
					{ model: "m", messages: [userMessage], mcpServers },
					{ ollama, openToolbox: async () => toolbox },
					{ onEvent: jest.fn(), signal: abortController.signal },
				),
			).rejects.toThrow();
			expect(ollama.chat).toHaveBeenCalledTimes(1);
			expect(toolbox.close).toHaveBeenCalledTimes(1);
		});
	});

	it("propagates toolbox connection failures", async () => {
		const ollama = makeOllama();

		await expect(
			runAgent(
				{ model: "m", messages: [userMessage], mcpServers },
				{
					ollama,
					openToolbox: async () => {
						throw new AgentError(502, "MCP down");
					},
				},
			),
		).rejects.toMatchObject({ statusCode: 502 });
		expect(ollama.chat).not.toHaveBeenCalled();
	});
});
