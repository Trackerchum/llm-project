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
});
