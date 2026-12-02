import { buildTitlePrompt, generateText, generateTitle, listModels } from "./ollamaOperations";

describe("ollamaOperations", () => {
	it("lists models", async () => {
		const ollama = {
			listModels: jest.fn(async () => ({ ok: true as const, models: ["a", "b"] })),
			generate: jest.fn(),
		};
		await expect(listModels(ollama)).resolves.toEqual(["a", "b"]);
	});

	it("maps Ollama failures to AgentErrors, defaulting to 502", async () => {
		const failing = {
			listModels: jest.fn(async () => ({ ok: false as const, error: "ollama_error", status: 500, body: "x" })),
			generate: jest.fn(async () => ({ ok: false as const, error: "fetch failed" })),
		};

		await expect(listModels(failing)).rejects.toMatchObject({ statusCode: 500, message: "ollama_error" });
		await expect(generateText(failing, "m", "p")).rejects.toMatchObject({
			statusCode: 502,
			message: "fetch failed",
		});
		await expect(generateTitle(failing, "m", "p")).rejects.toMatchObject({ statusCode: 502 });
	});

	it("generates plain text", async () => {
		const ollama = {
			listModels: jest.fn(),
			generate: jest.fn(async () => ({ ok: true as const, response: "hi" })),
		};
		await expect(generateText(ollama, "m", "say hi")).resolves.toBe("hi");
		expect(ollama.generate).toHaveBeenCalledWith("say hi", "m");
	});

	it("wraps the prompt for titles and trims the result", async () => {
		const ollama = {
			listModels: jest.fn(),
			generate: jest.fn(async () => ({ ok: true as const, response: "  Cat Facts \n" })),
		};

		await expect(generateTitle(ollama, "m", "Tell me about cats")).resolves.toBe("Cat Facts");
		expect(ollama.generate).toHaveBeenCalledWith(buildTitlePrompt("Tell me about cats"), "m");
		expect(buildTitlePrompt("Tell me about cats")).toContain('"Tell me about cats"');
	});
});
