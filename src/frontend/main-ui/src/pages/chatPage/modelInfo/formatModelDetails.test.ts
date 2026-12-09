import { describe, expect, it } from "vitest";
import {
	formatBytes,
	formatCapabilities,
	formatContextLength,
	formatParameterCount,
	formatQuantization,
	modelPageLink,
} from "./formatModelDetails";
import { findModelDescription } from "./modelDescriptions";

describe("formatModelDetails", () => {
	it("formats parameter counts", () => {
		expect(formatParameterCount(8030261248)).toBe("8.0 billion");
		expect(formatParameterCount(1235814432)).toBe("1.2 billion");
		expect(formatParameterCount(137000000)).toBe("137 million");
	});

	it("formats context lengths", () => {
		expect(formatContextLength(131072)).toBe("128K tokens (about 98,000 words)");
		expect(formatContextLength(2000)).toBe("2,000 tokens (about 1,500 words)");
	});

	it("formats sizes", () => {
		expect(formatBytes(4920753328)).toBe("4.9 GB");
		expect(formatBytes(274302450)).toBe("274 MB");
	});

	it("explains common quantizations", () => {
		expect(formatQuantization("Q4_K_M")).toBe("Q4_K_M (4-bit, compressed)");
		expect(formatQuantization("F16")).toBe("F16 (16-bit, uncompressed)");
		expect(formatQuantization("odd")).toBe("odd");
	});

	it("labels capabilities, keeping unknown ones as they are", () => {
		expect(formatCapabilities(["completion", "tools", "new-thing"])).toBe("Chat, Tool use, new-thing");
	});

	it("links models to their pages", () => {
		expect(modelPageLink("llama3.1:8b")).toEqual({ url: "https://ollama.com/library/llama3.1", site: "Ollama" });
		expect(modelPageLink("mistral")).toEqual({ url: "https://ollama.com/library/mistral", site: "Ollama" });
		expect(modelPageLink("someone/model:q4")).toEqual({ url: "https://ollama.com/someone/model", site: "Ollama" });
		expect(modelPageLink("registry.ollama.ai/library/qwen3:4b")).toEqual({
			url: "https://ollama.com/library/qwen3",
			site: "Ollama",
		});
		expect(modelPageLink("hf.co/org/model-GGUF:Q4_K_M")).toEqual({
			url: "https://huggingface.co/org/model-GGUF",
			site: "Hugging Face",
		});
		expect(modelPageLink("registry.example.com:5000/team/model:1")).toBeUndefined();
	});
});

describe("findModelDescription", () => {
	it("matches the exact name, treating no tag as :latest", () => {
		expect(findModelDescription("qwen3.8:27b")).toBeDefined();
		expect(findModelDescription("qwen3.8:122b")).toBeUndefined();
		expect(findModelDescription("unknown")).toBeUndefined();
	});
});
