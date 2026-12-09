import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ModelDetails } from "../../../fetch/ChatClient";
import ModelInfo from "./ModelInfo";

const qwen: ModelDetails = {
	name: "qwen3.8:27b",
	parameterCount: 27_300_000_000,
	contextLength: 262_144,
	sizeBytes: 17_700_000_000,
	capabilities: ["completion", "vision"],
	quantization: "Q4_K_M",
	family: "qwen35",
};

const lfm: ModelDetails = {
	name: "lfm3:1.7b",
	parameterCount: 1_700_000_000,
	capabilities: ["completion", "tools"],
};

/**
 * Renders the info button and shows its popover. jsdom hides a closed popover, as a browser does, but has no Popover
 * API to open it with, so the panel is shown by taking its popover attribute away.
 */
const renderModelInfo = (onModelChange: (model: string) => void = () => {}, details: ModelDetails[] = [qwen]) => {
	const result = render(
		<ModelInfo
			models={details.map((model) => model.name)}
			details={details}
			selectedModel={qwen.name}
			onModelChange={onModelChange}
		/>,
	);
	result.container.querySelector("[popover]")?.removeAttribute("popover");
	return result;
};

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

	it("lets users pick another model from its card", () => {
		const onModelChange = vi.fn();
		renderModelInfo(onModelChange, [qwen, lfm]);

		fireEvent.click(screen.getByRole("button", { name: /Use this model.*lfm3:1\.7b/, hidden: true }));

		expect(onModelChange).toHaveBeenCalledWith("lfm3:1.7b");
	});

	it("marks the selected model instead of offering to pick it", () => {
		renderModelInfo(undefined, [qwen, lfm]);

		expect(screen.getByText("Selected")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /qwen3\.8:27b/, hidden: true })).not.toBeInTheDocument();
	});
});
