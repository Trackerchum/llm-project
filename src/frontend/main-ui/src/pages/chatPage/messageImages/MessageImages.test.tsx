import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import MessageImages from "./MessageImages";

const mockGetChatImage = vi.fn();
vi.mock("../../../fetch", () => ({
	// A function, not an arrow function: the component calls `new ChatClient()`.
	ChatClient: vi.fn().mockImplementation(function () {
		return { getChatImage: (...args: unknown[]) => mockGetChatImage(...args) };
	}),
}));

beforeEach(() => {
	// jsdom has no object URLs. Set before each test, since the test setup resets mocks.
	URL.createObjectURL = vi.fn(() => "blob:saved-image");
});

afterEach(() => mockGetChatImage.mockReset());

test("shows an image just sent as it is", () => {
	render(<MessageImages chatId="" images={[{ kind: "local", url: "data:image/jpeg;base64,AAAA" }]} />);

	expect(screen.getByRole("list", { name: "Attached image" })).toBeInTheDocument();
	expect(screen.getByRole("img", { name: "Attachment 1 of 1" })).toHaveAttribute(
		"src",
		"data:image/jpeg;base64,AAAA",
	);
});

test("fetches a saved image with the user's credentials, and shows it", async () => {
	mockGetChatImage.mockResolvedValue({ isError: false, data: new Blob(["image"]), headers: new Headers() });

	render(<MessageImages chatId="chat-1" images={[{ kind: "saved", imageId: "abc" }]} />);

	expect(screen.getByRole("img", { name: "Attachment 1 of 1 (loading)" })).toBeInTheDocument();
	expect(await screen.findByRole("img", { name: "Attachment 1 of 1" })).toHaveAttribute("src", "blob:saved-image");
	expect(mockGetChatImage).toHaveBeenCalledWith("chat-1", "abc");
});

test("says so when a saved image can't be loaded", async () => {
	mockGetChatImage.mockResolvedValue({ isError: true, error: "Image not found.", headers: new Headers() });

	render(
		<MessageImages
			chatId="chat-2"
			images={[
				{ kind: "saved", imageId: "gone" },
				{ kind: "local", url: "data:image/jpeg;base64,AAAA" },
			]}
		/>,
	);

	expect(screen.getByRole("list", { name: "Attached images" })).toBeInTheDocument();
	expect(await screen.findByRole("img", { name: "Attachment 1 of 2 (could not be loaded)" })).toBeInTheDocument();
});
