import { describe, expect, it, vi } from "vitest";
import { Message } from "../contracts";
import {
	compressContext,
	conversationTokens,
	estimateTokens,
	isSummary,
	SUMMARY_PREFIX,
	TOKENS_PER_IMAGE,
	TOKENS_PER_TOOL_RESULT,
} from "./compressContext";

const reply = (content: string) => ({
	ok: true as const,
	response: { model: "m", created_at: "", message: { role: "assistant" as const, content } },
});

const system: Message = { role: "system", content: "You are a chat assistant." };
const question: Message = { role: "user", content: "And what about Mars?" };

/** A conversation of `turns` question-and-answer pairs, each message `size` characters long. */
const conversation = (turns: number, size = 350): Message[] =>
	Array.from({ length: turns }, (_, turn): Message[] => [
		{ role: "user", content: `Question ${turn} `.padEnd(size, "q") },
		{ role: "assistant", content: `Answer ${turn} `.padEnd(size, "a") },
	]).flat();

describe("compressContext", () => {
	it("estimates tokens from characters, plus a share for each message and image", () => {
		const text: Message = { role: "user", content: "x".repeat(350) };
		const withImages: Message = { ...text, images: ["a", "b"] };
		expect(estimateTokens([text])).toBe(104);
		expect(estimateTokens([withImages])).toBe(104 + 2 * TOKENS_PER_IMAGE);
	});

	it("counts numbers, hashes and GUIDs at a token a character", () => {
		const guid: Message = { role: "user", content: "3f2a9c4e-7b1d-4e8a-9c0f-5d6e7a8b9c01" };
		// "20-" at a token a character, the other 13 characters at 3.5 a token.
		const walk: Message = { role: "user", content: "a 20-minute walk" };
		// Hexadecimal letters without a digit are ordinary text.
		const words: Message = { role: "user", content: "a decaf coffee" };
		expect(estimateTokens([guid])).toBe(4 + 36);
		expect(estimateTokens([walk])).toBe(4 + Math.ceil(3 + 13 / 3.5));
		expect(estimateTokens([words])).toBe(4 + Math.ceil(14 / 3.5));
	});

	it("counts a tool result's name and the tokens its template adds", () => {
		const result: Message = { role: "tool", tool_name: "getDate", content: "x".repeat(343) };
		expect(estimateTokens([result])).toBe(104 + TOKENS_PER_TOOL_RESULT);
	});

	it("counts an assistant message's tool calls", () => {
		const calls = [{ id: "call", function: { name: "getDate", arguments: { timezone: "UTC" } } }];
		const call: Message = { role: "assistant", content: "", tool_calls: calls };
		expect(estimateTokens([call])).toBe(4 + Math.ceil(JSON.stringify(calls).length / 3.5));
	});

	it("leaves a conversation that fits alone", async () => {
		const ollama = { chat: vi.fn() };
		const messages = [system, ...conversation(2), question];

		const result = await compressContext({ ollama, model: "m", messages, contextWindow: 8192 });

		expect(result).toEqual({ messages });
		expect(ollama.chat).not.toHaveBeenCalled();
	});

	it("replaces the messages between the system prompt and the question with a summary", async () => {
		const ollama = { chat: vi.fn().mockResolvedValue(reply("The user asked about the planets.")) };
		const onEvent = vi.fn();
		const earlier = conversation(10);

		const result = await compressContext({
			ollama,
			model: "m",
			messages: [system, ...earlier, question],
			contextWindow: 2048,
			modelOptions: { num_ctx: 2048 },
			onEvent,
		});

		expect(result.messages).toEqual([
			system,
			{ role: "system", content: `${SUMMARY_PREFIX}The user asked about the planets.` },
			question,
		]);
		expect(isSummary(result.messages[1])).toBe(true);
		expect(result.compression).toEqual({
			summary: "The user asked about the planets.",
			compressedMessages: earlier.length,
		});
		expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
			{ type: "context_compression", phase: "started" },
			{ type: "context_compression", phase: "finished" },
		]);
		// Summarised with the same model options as chat requests, so Ollama doesn't reload the model.
		expect(ollama.chat.mock.calls[0][0].options).toEqual({ num_ctx: 2048 });
		expect(ollama.chat.mock.calls[0][0].messages[1].content).toContain("User: Question 0");
	});

	it("summarises a conversation too long for one request a part at a time, carrying the summary forward", async () => {
		const ollama = {
			chat: vi
				.fn()
				.mockResolvedValueOnce(reply("First part."))
				.mockResolvedValueOnce(reply("<think>hmm</think>First and second parts."))
				.mockResolvedValue(reply("Everything.")),
		};

		const result = await compressContext({
			ollama,
			model: "m",
			messages: [system, ...conversation(20, 1000), question],
			contextWindow: 4096,
		});

		expect(ollama.chat.mock.calls.length).toBeGreaterThan(2);
		expect(ollama.chat.mock.calls[1][0].messages[1].content).toContain("The summary so far:\nFirst part.");
		expect(ollama.chat.mock.calls[2][0].messages[1].content).toContain("First and second parts.");
		expect(result.compression?.summary).toBe("Everything.");
	});

	it("mentions images and an earlier summary to the summariser, without sending images", async () => {
		const ollama = { chat: vi.fn().mockResolvedValue(reply("New summary.")) };
		const earlierSummary: Message = { role: "system", content: `${SUMMARY_PREFIX}Old summary.` };
		const withImage: Message = { role: "user", content: "What is this?", images: ["aGk="] };

		await compressContext({
			ollama,
			model: "m",
			messages: [system, earlierSummary, withImage, ...conversation(10), question],
			contextWindow: 2048,
		});

		const sent = ollama.chat.mock.calls[0][0].messages[1].content as string;
		expect(sent).toContain("Summary of the conversation before this point:\nOld summary.");
		expect(sent).toContain("User [1 image attached]: What is this?");
		expect(JSON.stringify(ollama.chat.mock.calls[0][0])).not.toContain("aGk=");
	});

	it("goes on with the whole conversation, and says so, if summarising fails", async () => {
		const ollama = { chat: vi.fn().mockResolvedValue({ ok: false, error: "boom", statusCode: 500, body: "" }) };
		const onEvent = vi.fn();
		const messages = [system, ...conversation(10), question];

		const result = await compressContext({ ollama, model: "m", messages, contextWindow: 2048, onEvent });

		expect(result).toEqual({ messages });
		expect(onEvent).toHaveBeenLastCalledWith({ type: "context_compression", phase: "failed" });
	});

	it("goes by the model's count of the conversation so far, estimating only what came after it", async () => {
		const short = [system, ...conversation(2), question];
		const compressing = { chat: vi.fn().mockResolvedValue(reply("A summary.")) };
		const counted = await compressContext({
			ollama: compressing,
			model: "m",
			messages: short,
			contextWindow: 8192,
			measured: { tokens: 7000, messages: short.length - 1 },
		});
		expect(counted.compression).toBeDefined();

		const long = [system, ...conversation(10), question];
		const leaving = { chat: vi.fn() };
		const measured = { tokens: 500, messages: long.length - 1 };
		expect(conversationTokens(long, measured)).toBe(500 + estimateTokens([question]));
		await expect(
			compressContext({ ollama: leaving, model: "m", messages: long, contextWindow: 2048, measured }),
		).resolves.toEqual({ messages: long });
		expect(leaving.chat).not.toHaveBeenCalled();
	});

	it("estimates the whole conversation if the count was of more messages than it has", () => {
		const messages = [system, question];
		expect(conversationTokens(messages, { tokens: 9000, messages: 5 })).toBe(estimateTokens(messages));
	});

	it("doesn't compress a first message, however long", async () => {
		const ollama = { chat: vi.fn() };
		const messages = [system, { role: "user" as const, content: "x".repeat(20000) }];

		expect(await compressContext({ ollama, model: "m", messages, contextWindow: 2048 })).toEqual({ messages });
	});
});
