import { render, screen } from "@testing-library/react";
import App from "./App";
import { GlobalProvider } from "../globalProvider";

beforeEach(() => {
	// jsdom has no Cookie Store API; GlobalProvider reads the signed-in user from it on mount.
	Object.defineProperty(window, "cookieStore", {
		configurable: true,
		value: {
			get: jest.fn().mockResolvedValue(null),
			set: jest.fn().mockResolvedValue(undefined),
			delete: jest.fn().mockResolvedValue(undefined),
		},
	});
});

test("renders the home page for a signed-out visitor", async () => {
	render(
		<GlobalProvider>
			<App />
		</GlobalProvider>,
	);

	expect(await screen.findByRole("heading", { level: 1, name: "Chat with AI, your way" })).toBeInTheDocument();
	expect(screen.getByRole("link", { name: "Login/sign up" })).toBeInTheDocument();
	expect(screen.getByRole("link", { name: "Create an account" })).toBeInTheDocument();
});
