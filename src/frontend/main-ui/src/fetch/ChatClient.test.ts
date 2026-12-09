import { ReadableStream } from "stream/web";
import { ChatClient } from "./ChatClient";
import { fetcher } from "./fetcher";

jest.mock("./fetcher", () => ({ fetcher: jest.fn() }));

// The jsdom bundled with Create React App has no ReadableStream; Node's is the same API.
Object.assign(global, { ReadableStream });

const mockFetcher = fetcher as jest.MockedFunction<typeof fetcher>;

const eventStream = (events: Array<{ event: string; data: unknown }>) => {
	const encoder = new TextEncoder();
	return new ReadableStream<Uint8Array>({
		start(controller) {
			for (const { event, data } of events) {
				controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
			}
			controller.close();
		},
	});
};

const handlers = () => ({ onDelta: jest.fn(), onDiscard: jest.fn(), onName: jest.fn() });

describe("ChatClient.streamPrompt", () => {
	beforeEach(() => mockFetcher.mockReset());

	it("passes a new chat's name to onName as soon as it arrives, before the answer is complete", async () => {
		const done = { ok: true, response: "Hi there", chatId: "chat-1", name: "Greeting" };
		mockFetcher.mockResolvedValue({
			isError: false,
			headers: new Headers(),
			data: eventStream([
				{ event: "name", data: { name: "Greeting" } },
				{ event: "delta", data: { type: "delta", content: "Hi there" } },
				{ event: "done", data: done },
			]),
		});
		const streamHandlers = handlers();
		const order: string[] = [];
		streamHandlers.onName.mockImplementation(() => order.push("name"));
		streamHandlers.onDelta.mockImplementation(() => order.push("delta"));

		const result = await new ChatClient().streamPrompt(
			{ prompt: "hello", chatId: "", model: "llama" },
			streamHandlers,
		);

		expect(streamHandlers.onName).toHaveBeenCalledWith("Greeting");
		expect(order).toEqual(["name", "delta"]);
		expect(result).toEqual({ ok: true, data: done });
	});

	it("reports the chat being compressed, and where, before and with the answer", async () => {
		const compression = { compressedAt: "2026-12-08T14:32:00.000Z", summary: "Earlier, the user asked..." };
		const done = { ok: true, response: "Mars is red.", chatId: "chat-1", name: "Planets", compression };
		mockFetcher.mockResolvedValue({
			isError: false,
			headers: new Headers(),
			data: eventStream([
				{ event: "context_compression", data: { type: "context_compression", phase: "started" } },
				{ event: "context_compression", data: { type: "context_compression", phase: "finished" } },
				{ event: "delta", data: { type: "delta", content: "Mars is red." } },
				{ event: "done", data: done },
			]),
		});
		const onContextCompression = jest.fn();

		const result = await new ChatClient().streamPrompt(
			{ prompt: "And Mars?", chatId: "chat-1", model: "llama" },
			{ ...handlers(), onContextCompression },
		);

		expect(onContextCompression.mock.calls).toEqual([["started"], ["finished"]]);
		expect(result).toEqual({ ok: true, data: done });
	});
});
