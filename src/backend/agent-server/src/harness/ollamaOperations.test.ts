import { describe, expect, it, vi } from "vitest";
import { getTelemetry, setTelemetry } from "../telemetry";
import {
	buildTitlePrompt,
	canReadImages,
	contextWindow,
	generateText,
	generateTitle,
	listModels,
} from "./ollamaOperations";

describe("ollamaOperations", () => {
	it("takes the context window chat requests ask for, or Ollama's default, capped at what the model supports", async () => {
		const showing = (result: unknown) => ({ showModel: vi.fn(async () => result) }) as never;
		const supporting = (contextLength?: number) => showing({ ok: true, info: { contextLength } });

		await expect(contextWindow(supporting(131072), "m", 8192)).resolves.toBe(8192);
		await expect(contextWindow(supporting(131072), "m")).resolves.toBe(4096);
		await expect(contextWindow(supporting(2048), "m", 8192)).resolves.toBe(2048);
		await expect(contextWindow(supporting(undefined), "m", 8192)).resolves.toBe(8192);
		await expect(contextWindow(showing({ ok: false, error: "down" }), "m", 8192)).resolves.toBe(8192);
	});

	it("says a model reads images only if it has the vision capability, or Ollama does not say", async () => {
		const showing = (result: unknown) => ({ showModel: vi.fn(async () => result) }) as never;
		const withCapabilities = (capabilities?: string[]) => showing({ ok: true, info: { capabilities } });

		await expect(canReadImages(withCapabilities(["completion", "vision"]), "m")).resolves.toBe(true);
		await expect(canReadImages(withCapabilities(["completion"]), "m")).resolves.toBe(false);
		await expect(canReadImages(withCapabilities(undefined), "m")).resolves.toBe(true);
		await expect(canReadImages(showing({ ok: false, error: "down" }), "m")).resolves.toBe(true);
	});

	it("lists models with the details /api/show adds, keeping models it could not show", async () => {
		const ollama = {
			listModels: vi.fn(async () => ({
				ok: true as const,
				models: [{ name: "a", parameterSize: "1.2B" }, { name: "b" }],
			})),
			showModel: vi.fn(async (name: string) =>
				name === "a"
					? { ok: true as const, info: { contextLength: 131072, capabilities: ["completion"] } }
					: { ok: false as const, error: "ollama_error", status: 404 },
			),
			generate: vi.fn(),
		};
		const original = getTelemetry();
		const warn = vi.fn();
		setTelemetry({ ...original, logger: { ...original.logger, warn } });

		try {
			await expect(listModels(ollama)).resolves.toEqual([
				{ name: "a", parameterSize: "1.2B", contextLength: 131072, capabilities: ["completion"] },
				{ name: "b" },
			]);
		} finally {
			setTelemetry(original);
		}
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0].slice(0, 2)).toEqual([
			"Could not get model details from Ollama",
			{ model: "b", reason: "ollama_error" },
		]);
	});

	it("leaves out models that can't chat, such as embedding models", async () => {
		const capabilities: Record<string, string[] | undefined> = {
			embedder: ["embedding"],
			chatter: ["completion", "tools"],
			old: undefined,
		};
		const ollama = {
			listModels: vi.fn(async () => ({
				ok: true as const,
				models: Object.keys(capabilities).map((name) => ({ name })),
			})),
			showModel: vi.fn(async (name: string) => ({
				ok: true as const,
				info: { capabilities: capabilities[name] },
			})),
			generate: vi.fn(),
		};

		const models = await listModels(ollama);

		expect(models.map((model) => model.name)).toEqual(["chatter", "old"]);
	});

	it("maps Ollama failures to AgentErrors, defaulting to 502", async () => {
		const failing = {
			listModels: vi.fn(async () => ({ ok: false as const, error: "ollama_error", status: 500, body: "x" })),
			showModel: vi.fn(),
			generate: vi.fn(async () => ({ ok: false as const, error: "fetch failed" })),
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
			listModels: vi.fn(),
			showModel: vi.fn(),
			generate: vi.fn(async () => ({ ok: true as const, response: "hi" })),
		};
		await expect(generateText(ollama, "m", "say hi")).resolves.toBe("hi");
		expect(ollama.generate).toHaveBeenCalledWith("say hi", "m", undefined);

		await generateText(ollama, "m", "say hi", { num_ctx: 8192 });
		expect(ollama.generate).toHaveBeenLastCalledWith("say hi", "m", { num_ctx: 8192 });
	});

	it("wraps the prompt for titles and trims the result", async () => {
		const ollama = {
			listModels: vi.fn(),
			showModel: vi.fn(),
			generate: vi.fn(async () => ({ ok: true as const, response: "  Cat Facts \n" })),
		};

		await expect(generateTitle(ollama, "m", "Tell me about cats")).resolves.toBe("Cat Facts");
		expect(ollama.generate).toHaveBeenCalledWith(buildTitlePrompt("Tell me about cats"), "m", undefined);
		expect(buildTitlePrompt("Tell me about cats")).toContain('"Tell me about cats"');
	});

	it("sends the chat model options with title requests, so Ollama does not reload the model", async () => {
		const ollama = {
			listModels: vi.fn(),
			showModel: vi.fn(),
			generate: vi.fn(async () => ({ ok: true as const, response: "Cat Facts" })),
		};

		await generateTitle(ollama, "m", "Tell me about cats", { num_ctx: 8192 });

		expect(ollama.generate).toHaveBeenCalledWith(buildTitlePrompt("Tell me about cats"), "m", { num_ctx: 8192 });
	});
});
