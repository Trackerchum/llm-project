import { render, screen } from "@testing-library/react";
import ModelInfo from "./ModelInfo";

const qwen = {
	name: "qwen3.8:27b",
	parameterCount: 27_300_000_000,
	contextLength: 262_144,
	sizeBytes: 17_700_000_000,
	capabilities: ["completion", "vision"],
	quantization: "Q4_K_M",
	family: "qwen35",
};

const renderModelInfo = () => render(<ModelInfo models={[qwen.name]} details={[qwen]} selectedModel={qwen.name} />);

describe("ModelInfo", () => {
	it("shows the key facts on each card", () => {
		renderModelInfo();

		for (const term of ["Parameters", "Context window", "Size", "Supports"]) {
			expect(screen.getByText(term, { selector: "dt" })).toBeVisible();
		}
		expect(screen.getByText("Chat, Image input")).toBeVisible();
	});

	it("keeps the description and the other facts behind More details", () => {
		renderModelInfo();

		expect(screen.getByText(/Best for:/)).not.toBeVisible();
		expect(screen.getByText("Quantization", { selector: "dt" })).not.toBeVisible();
		expect(screen.getByRole("link", { name: /Model page on Ollama/, hidden: true })).not.toBeVisible();
	});

	it("doesn't tell users what hardware a model needs", () => {
		renderModelInfo();

		expect(screen.queryByText(/Keep in mind/)).not.toBeInTheDocument();
	});
});
