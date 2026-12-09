import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContextUsage } from "../../../types/chat";
import ContextMeter from "./ContextMeter";
import { contextLevel } from "./contextLevel";
import ContextWarning from "./ContextWarning";

const usage = (tokens: number, overrides: Partial<ContextUsage> = {}): ContextUsage => ({
	model: "llama",
	tokens,
	messages: 3,
	contextWindow: 10000,
	compressAt: 0.6,
	estimated: false,
	...overrides,
});

describe("contextLevel", () => {
	it("warns from three quarters of the way to the compression point, and is full past it", () => {
		expect(contextLevel(usage(4499))).toBe("ok");
		expect(contextLevel(usage(4500))).toBe("filling");
		expect(contextLevel(usage(5999))).toBe("filling");
		expect(contextLevel(usage(6000))).toBe("full");
	});
});

describe("ContextMeter", () => {
	it("shows how full the context window is, with the details", () => {
		render(<ContextMeter usage={usage(3820)} selectedModel="llama" />);

		const meter = screen.getByRole("meter", { name: "Context" });
		expect(meter).toHaveAttribute("aria-valuenow", "38");
		expect(meter).toHaveAttribute("aria-valuetext", expect.stringContaining("38% full. 3,820 of 10,000 tokens"));
		expect(meter).toHaveAttribute("aria-valuetext", expect.stringContaining("summarised at 60%"));
		expect(screen.getByText("38% full")).toBeInTheDocument();
	});

	it("says when the count is an estimate, or from another model", () => {
		render(<ContextMeter usage={usage(1000, { estimated: true })} selectedModel="mistral" />);

		const text = screen.getByRole("meter").getAttribute("aria-valuetext");
		expect(text).toContain("About 1,000 of");
		expect(text).toContain("Other models count and fit tokens differently.");
	});
});

describe("ContextWarning", () => {
	it("says nothing while there is room", () => {
		render(<ContextWarning usage={usage(2000)} onStartNewChat={vi.fn()} />);
		expect(screen.getByRole("status")).toBeEmptyDOMElement();
	});

	it("warns as the chat fills, and offers a new chat", async () => {
		const onStartNewChat = vi.fn();
		render(<ContextWarning usage={usage(5000)} onStartNewChat={onStartNewChat} />);

		expect(screen.getByRole("status")).toHaveTextContent(
			"This chat is filling the context window. At 60%, the earlier messages will be summarised",
		);
		await userEvent.click(screen.getByRole("button", { name: "New chat" }));
		expect(onStartNewChat).toHaveBeenCalled();
	});

	it("says the next message will be summarised once it is full", () => {
		render(<ContextWarning usage={usage(7000)} onStartNewChat={vi.fn()} />);
		expect(screen.getByRole("status")).toHaveTextContent("Your next message will summarise the earlier ones first");
	});

	it("stays dismissed until the chat moves on to the next level", async () => {
		const { rerender } = render(<ContextWarning usage={usage(5000)} onStartNewChat={vi.fn()} />);

		await userEvent.click(screen.getByRole("button", { name: "Dismiss context warning" }));
		expect(screen.getByRole("status")).toBeEmptyDOMElement();

		rerender(<ContextWarning usage={usage(5500)} onStartNewChat={vi.fn()} />);
		expect(screen.getByRole("status")).toBeEmptyDOMElement();

		rerender(<ContextWarning usage={usage(6500)} onStartNewChat={vi.fn()} />);
		expect(screen.getByRole("status")).toHaveTextContent("filled the context window");
	});
});
