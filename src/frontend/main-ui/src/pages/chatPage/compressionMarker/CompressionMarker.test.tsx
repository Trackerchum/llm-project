import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CompressionMarker from "./CompressionMarker";

test("says the chat was compressed, and shows the summary on request", () => {
	render(<CompressionMarker summary="The user asked about Mars." compressedAt="2026-12-08T14:32:00.000Z" />);

	const marker = screen.getByRole("note", { name: "Chat compressed" });
	expect(marker).toHaveTextContent("Context window full: the messages above were summarised");
	// When, in the reader's own format.
	expect(marker).toHaveTextContent("2026");

	const summary = screen.getByText("The user asked about Mars.");
	expect(summary).not.toBeVisible();
	userEvent.click(screen.getByText("Show the summary"));
	expect(summary).toBeVisible();
});
