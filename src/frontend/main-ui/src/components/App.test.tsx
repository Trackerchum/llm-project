import { beforeEach, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import App from "./App";
import { GlobalProvider } from "../globalProvider";
import { SESSION_EXPIRED_MESSAGE } from "../auth/session";
import { makeToken } from "../auth/testTokens";
import { userCookieKey } from "../helpers/constants";

beforeEach(() => {
	// jsdom has no Cookie Store API; GlobalProvider reads the signed-in user from it on mount.
	Object.defineProperty(window, "cookieStore", {
		configurable: true,
		value: {
			get: vi.fn().mockResolvedValue(null),
			set: vi.fn().mockResolvedValue(undefined),
			delete: vi.fn().mockResolvedValue(undefined),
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

test("signs out and says so when an expired session cannot be refreshed", async () => {
	const expiredUser = { id: "user-1", firstName: "Test", email: "test@test.com", token: makeToken(-60) };
	window.cookieStore.get = vi.fn().mockResolvedValue({ name: userCookieKey, value: JSON.stringify(expiredUser) });
	const fetchMock = vi
		.spyOn(window, "fetch")
		.mockResolvedValue(new Response("Your session has expired. Please log in again.", { status: 401 }));

	try {
		render(
			<GlobalProvider>
				<App />
			</GlobalProvider>,
		);

		expect(await screen.findByText(SESSION_EXPIRED_MESSAGE)).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Login/sign up" })).toBeInTheDocument();
		expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/user\/refresh$/);
		expect(window.cookieStore.delete).toHaveBeenCalledWith(userCookieKey);
	} finally {
		fetchMock.mockRestore();
	}
});
