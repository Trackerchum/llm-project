import { Message } from "../contracts";
import { RetrievedContext, WebRetriever } from "../rag";
import { AgentError } from "./AgentError";
import { estimateTokens } from "./compressContext";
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

	describe("with images", () => {
		const image = "aW1hZ2U=";
		const withImage: Message = { role: "user", content: "Add up the numbers", images: [image] };

		it("sends the question's images to the model and keeps them in the transcript", async () => {
			const ollama = makeOllama(assistant({ content: "42" }));
			const canReadImages = jest.fn(async () => true);

			const result = await runAgent({ model: "m", messages: [withImage] }, { ollama, canReadImages });

			expect(canReadImages).toHaveBeenCalledWith("m");
			expect(ollama.chat.mock.calls[0][0].messages[1]).toEqual(withImage);
			expect(result.messages.slice(1)).toEqual([withImage, { role: "assistant", content: "42" }]);
		});

		it("does not ask whether the model reads images when there are none", async () => {
			const canReadImages = jest.fn(async () => false);

			await runAgent(
				{ model: "m", messages: [userMessage] },
				{ ollama: makeOllama(assistant({ content: "ok" })), canReadImages },
			);

			expect(canReadImages).not.toHaveBeenCalled();
		});

		it("fails with a 400 when the question has images and the model cannot read them", async () => {
			const ollama = makeOllama();
			const openToolbox = jest.fn();

			await expect(
				runAgent(
					{ model: "m", messages: [withImage], mcpServers },
					{ ollama, canReadImages: async () => false, openToolbox },
				),
			).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("cannot read images") });
			expect(ollama.chat).not.toHaveBeenCalled();
			expect(openToolbox).not.toHaveBeenCalled();
		});

		it("leaves earlier images out for a model that cannot read them, but keeps them in the transcript", async () => {
			const ollama = makeOllama(assistant({ content: "ok" }));
			const history: Message[] = [withImage, { role: "assistant", content: "42" }, userMessage];

			const result = await runAgent(
				{ model: "m", messages: history },
				{ ollama, canReadImages: async () => false },
			);

			expect(ollama.chat.mock.calls[0][0].messages[1]).toEqual({ role: "user", content: "Add up the numbers" });
			expect(result.messages[1]).toEqual(withImage);
		});
	});

	describe("with web search", () => {
		const question: Message = { role: "user", content: "Who won the 2026 world cup?" };
		const context: RetrievedContext = {
			queries: ["2026 world cup winner"],
			sources: [
				{ id: 1, title: "Final report", url: "https://news.example/final" },
				{ id: 2, title: "Squads", url: "https://news.example/squads" },
			],
			passages: [
				{ sourceId: 1, text: "Spain beat Brazil 2-1 in the final." },
				{ sourceId: 2, text: "Both squads were announced in May." },
			],
		};
		const plan = (search: boolean, queries: string[] = []) =>
			assistant({ content: JSON.stringify({ search, queries }) });
		const makeRetriever = (retrieve: WebRetriever["retrieve"] = jest.fn(async () => context)): WebRetriever => ({
			retrieve,
		});
		/**
		 * Like makeOllama, but keeps a copy of each request (the harness goes on changing the array it sends), and
		 * streams each reply's content in one piece when asked to.
		 */
		const makeRecordingOllama = (...responses: ReturnType<typeof assistant>[]) => {
			const requests: { messages: Message[]; options?: unknown }[] = [];
			const chat = jest.fn(
				async (
					request: { messages: Message[] },
					_model: string,
					options?: { onDelta?: (s: string) => void },
				) => {
					requests.push(JSON.parse(JSON.stringify(request)));
					const response = responses.shift() as ReturnType<typeof assistant>;
					if (response.response.message.content) {
						options?.onDelta?.(response.response.message.content);
					}
					return response;
				},
			);
			return { chat, requests };
		};

		it("searches, shows the model the results with the question, and lists every source", async () => {
			const ollama = makeRecordingOllama(
				plan(true, ["2026 world cup winner"]),
				assistant({ content: "Spain won [1]." }),
			);
			const webRetriever = makeRetriever();
			const onEvent = jest.fn();

			const result = await runAgent(
				{ model: "m", messages: [question] },
				{ ollama, webRetriever, modelOptions: { num_ctx: 8192 } },
				{ onEvent },
			);

			expect(webRetriever.retrieve).toHaveBeenCalledWith(
				["2026 world cup winner"],
				"Who won the 2026 world cup?",
				undefined,
			);
			const answerRequest = ollama.requests[1];
			expect(answerRequest.options).toEqual({ num_ctx: 8192 });
			const shownQuestion = answerRequest.messages[answerRequest.messages.length - 1];
			expect(shownQuestion.role).toBe("user");
			expect(shownQuestion.content).toContain(
				"[1] Final report\nURL: https://news.example/final\nSpain beat Brazil",
			);
			expect(shownQuestion.content).toContain("Message: Who won the 2026 world cup?");

			const sourceList =
				"\n\nSources:\n[1] Final report - https://news.example/final\n[2] Squads - https://news.example/squads";
			expect(result.response).toBe(`Spain won [1].${sourceList}`);
			// The transcript keeps the question as asked, with a record of only the cited evidence.
			expect(result.messages.slice(1)).toEqual([
				{
					...question,
					webSearch: {
						searchedOn: expect.any(String),
						sources: [{ id: 1, title: "Final report", url: "https://news.example/final" }],
						passages: [{ sourceId: 1, text: "Spain beat Brazil 2-1 in the final." }],
					},
				},
				{ role: "assistant", content: result.response },
			]);
			expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
				{ type: "web_search", queries: ["2026 world cup winner"] },
				{
					type: "web_search_result",
					ok: true,
					sources: [
						{ title: "Final report", url: "https://news.example/final" },
						{ title: "Squads", url: "https://news.example/squads" },
					],
				},
				{ type: "delta", content: "Spain won [1]." },
				{ type: "delta", content: sourceList },
			]);
		});

		it("answers without searching when the model decides no search is needed", async () => {
			const ollama = makeRecordingOllama(plan(false), assistant({ content: "Hello!" }));
			const webRetriever = makeRetriever();

			const result = await runAgent({ model: "m", messages: [userMessage] }, { ollama, webRetriever });

			expect(webRetriever.retrieve).not.toHaveBeenCalled();
			expect(ollama.requests[1].messages[1]).toEqual(userMessage);
			expect(result.response).toBe("Hello!");
		});

		it("does not plan or search when the request turns web search off", async () => {
			const ollama = makeRecordingOllama(assistant({ content: "Hello!" }));
			const webRetriever = makeRetriever();

			await runAgent({ model: "m", messages: [userMessage], webSearch: "off" }, { ollama, webRetriever });

			expect(ollama.chat).toHaveBeenCalledTimes(1);
			expect(webRetriever.retrieve).not.toHaveBeenCalled();
		});

		it("tells the model when the search failed, and still answers", async () => {
			const ollama = makeRecordingOllama(plan(true, ["q"]), assistant({ content: "I could not find out." }));
			const webRetriever = makeRetriever(async () => {
				throw new Error("engine down");
			});
			const onEvent = jest.fn();

			const result = await runAgent({ model: "m", messages: [question] }, { ollama, webRetriever }, { onEvent });

			expect(ollama.requests[1].messages[1].content).toContain("found nothing useful");
			expect(onEvent).toHaveBeenCalledWith({ type: "web_search_result", ok: false, sources: [] });
			expect(result.response).toBe("I could not find out.");
		});

		it("keeps the search results in front of the model across tool rounds", async () => {
			const ollama = makeRecordingOllama(
				plan(true, ["q"]),
				assistant({ tool_calls: [toolCall("getDate")] }),
				assistant({ content: "Spain [1]." }),
			);
			const toolbox = makeToolbox(["getDate"]);

			const result = await runAgent(
				{ model: "m", messages: [question], mcpServers },
				{ ollama, webRetriever: makeRetriever(), openToolbox: async () => toolbox },
			);

			expect(ollama.requests[2].messages[1].content).toContain("Spain beat Brazil");
			expect(result.messages[1]).toMatchObject(question);
			expect(result.messages.map((message) => message.role)).toEqual([
				"system",
				"user",
				"assistant",
				"tool",
				"assistant",
			]);
		});

		it("shows earlier questions with the evidence their answers used, and keeps the records in the transcript", async () => {
			const record = {
				searchedOn: "Monday, 1 December 2026",
				sources: [{ id: 1, title: "Final report", url: "https://news.example/final" }],
				passages: [{ sourceId: 1, text: "Spain beat Brazil 2-1 in the final." }],
			};
			const earlier: Message = { role: "user", content: "Who won the 2026 world cup?", webSearch: record };
			const history: Message[] = [
				earlier,
				{ role: "assistant", content: "Spain [1]." },
				{ role: "user", content: "Who scored?" },
			];
			const ollama = makeRecordingOllama(plan(false), assistant({ content: "I am not sure." }));

			const result = await runAgent({ model: "m", messages: history }, { ollama, webRetriever: makeRetriever() });

			const expectedShown = {
				role: "user",
				content:
					"Who won the 2026 world cup?\n\n(Web search results the answer was based on, searched on Monday, " +
					"1 December 2026:\n\n[1] Final report\nURL: https://news.example/final\nSpain beat Brazil 2-1 in the final.)",
			};
			// The planner and the answer see the same earlier messages (so they share a prompt prefix).
			expect(ollama.requests[0].messages[1]).toEqual(expectedShown);
			expect(ollama.requests[1].messages[1]).toEqual(expectedShown);
			expect(ollama.requests[1].messages[3]).toEqual({ role: "user", content: "Who scored?" });
			expect(result.messages.slice(1)).toEqual([...history, { role: "assistant", content: "I am not sure." }]);
		});
		it("keeps the question's images with it while searching, and tells the planner about them without showing them", async () => {
			const withImage: Message = { role: "user", content: "Who won the 2026 world cup?", images: ["aW1n"] };
			const ollama = makeRecordingOllama(
				plan(true, ["2026 world cup winner"]),
				assistant({ content: "Spain [1]." }),
			);

			const result = await runAgent(
				{ model: "m", messages: [withImage] },
				{ ollama, webRetriever: makeRetriever() },
			);

			const planned = ollama.requests[0].messages[1];
			expect(planned).not.toHaveProperty("images");
			expect(planned.content).toContain("comes with an image, not shown here");
			const answered = ollama.requests[1].messages[1];
			expect(answered).toMatchObject({ role: "user", images: ["aW1n"] });
			expect(answered.content).toContain("Message: Who won the 2026 world cup?");
			expect(result.messages[1]).toMatchObject({ ...withImage, webSearch: expect.any(Object) });
		});

		it("keeps the images of earlier questions shown with their evidence", async () => {
			const record = {
				searchedOn: "Monday, 1 December 2026",
				sources: [{ id: 1, title: "Final report", url: "https://news.example/final" }],
				passages: [{ sourceId: 1, text: "Spain beat Brazil 2-1 in the final." }],
			};
			const earlier: Message = { role: "user", content: "Who is this?", images: ["aW1n"], webSearch: record };
			const history: Message[] = [earlier, { role: "assistant", content: "A player [1]." }, userMessage];
			const ollama = makeRecordingOllama(plan(false), assistant({ content: "Hello" }));

			const result = await runAgent({ model: "m", messages: history }, { ollama, webRetriever: makeRetriever() });

			expect(ollama.requests[1].messages[1]).toEqual({
				role: "user",
				content: expect.stringContaining("Who is this?\n\n(Web search results"),
				images: ["aW1n"],
			});
			expect(result.messages[1]).toEqual(earlier);
		});
	});
	describe("when the conversation fills the context window", () => {
		// About 1,700 tokens with the system prompt: summarised in one request at a 4,096 token window.
		const longHistory: Message[] = Array.from({ length: 6 }, (_, turn): Message[] => [
			{ role: "user", content: `Question ${turn} `.padEnd(400, "q") },
			{ role: "assistant", content: `Answer ${turn} `.padEnd(400, "a") },
		]).flat();

		it("summarises the earlier messages before answering, and reports the compression", async () => {
			const ollama = makeOllama(assistant({ content: "A summary." }), assistant({ content: "Hello!" }));
			const onEvent = jest.fn();

			const result = await runAgent(
				{ model: "m", messages: [...longHistory, userMessage] },
				{ ollama, contextWindow: async () => 4096, compressContextAt: 0.3 },
				{ onEvent },
			);

			expect(result.compression).toEqual({ summary: "A summary.", compressedMessages: longHistory.length });
			expect(result.messages).toEqual([
				{ role: "system", content: SYSTEM_PROMPT },
				{ role: "system", content: expect.stringContaining("A summary.") },
				userMessage,
				{ role: "assistant", content: "Hello!" },
			]);
			// The model answers from the summary, not the whole conversation.
			expect(ollama.chat.mock.calls[1][0].messages).not.toContainEqual(longHistory[0]);
			expect(onEvent).toHaveBeenCalledWith({ type: "context_compression", phase: "started" });
		});

		it("reports how much of the context window the conversation fills, as the model counted it", async () => {
			const counted = assistant({ content: "Hello!" });
			const ollama = makeOllama({
				...counted,
				response: { ...counted.response, prompt_eval_count: 900, eval_count: 20 },
			});

			const result = await runAgent(
				{ model: "m", messages: [userMessage] },
				{ ollama, contextWindow: async () => 8192 },
			);

			expect(result.contextUsage).toEqual({
				model: "m",
				tokens: 920,
				messages: 3,
				contextWindow: 8192,
				compressAt: 0.6,
				estimated: false,
			});
		});

		it("estimates how much it fills if the model doesn't say", async () => {
			const ollama = makeOllama(assistant({ content: "Hello!" }));

			const result = await runAgent(
				{ model: "m", messages: [userMessage] },
				{ ollama, contextWindow: async () => 8192 },
			);

			expect(result.contextUsage).toMatchObject({ estimated: true, tokens: estimateTokens(result.messages) });
		});

		it("compresses by the model's count from the previous run, if it was the same model", async () => {
			const history: Message[] = [
				{ role: "system", content: SYSTEM_PROMPT },
				{ role: "user", content: "Tell me about Mars." },
				{ role: "assistant", content: "Mars is the fourth planet." },
			];
			const contextUsage = {
				model: "m",
				tokens: 3000,
				messages: history.length,
				contextWindow: 4096,
				compressAt: 0.6,
				estimated: false,
			};
			const deps = { contextWindow: async () => 4096 };

			const sameModel = makeOllama(assistant({ content: "A summary." }), assistant({ content: "Hello!" }));
			const compressed = await runAgent(
				{ model: "m", messages: [...history, userMessage], contextUsage },
				{ ...deps, ollama: sameModel },
			);
			expect(compressed.compression).toBeDefined();

			const otherModel = makeOllama(assistant({ content: "Hello!" }));
			const left = await runAgent(
				{ model: "m", messages: [...history, userMessage], contextUsage: { ...contextUsage, model: "other" } },
				{ ...deps, ollama: otherModel },
			);
			expect(left).not.toHaveProperty("compression");
		});

		it("leaves the conversation alone without a context window to measure it against", async () => {
			const ollama = makeOllama(assistant({ content: "Hello!" }));

			const result = await runAgent({ model: "m", messages: [...longHistory, userMessage] }, { ollama });

			expect(result).not.toHaveProperty("compression");
			expect(result).not.toHaveProperty("contextUsage");
			expect(result.messages).toHaveLength(longHistory.length + 3);
		});
	});
});
