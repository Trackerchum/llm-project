import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import { fetcher } from "./fetcher";
import { makeToken } from "../auth/testTokens";
import { SESSION_EXPIRED_MESSAGE } from "../auth/session";
import { userCookieKey } from "../helpers/constants";

const jsonResponse = (status: number, body: unknown) =>
	new Response(typeof body === "string" ? body : JSON.stringify(body), {
		status,
		headers: { "Content-Type": typeof body === "string" ? "text/html" : "application/json" },
	});

const isRefresh = (url: unknown) => String(url).endsWith("/api/user/refresh");
const sentToken = (init: RequestInit | undefined) => new Headers(init?.headers).get("x-access-token");

let storedUser: { id: string; token: string } | null;
let fetchMock: MockInstance;

beforeEach(() => {
	storedUser = null;
	Object.defineProperty(window, "cookieStore", {
		configurable: true,
		value: {
			get: vi.fn(async (name: string) =>
				name === userCookieKey && storedUser ? { name, value: JSON.stringify(storedUser) } : null,
			),
			set: vi.fn(async (name: string, value: string) => {
				storedUser = JSON.parse(value);
			}),
			delete: vi.fn(async () => {
				storedUser = null;
			}),
		},
	});
	fetchMock = vi.spyOn(window, "fetch");
});

afterEach(() => {
	fetchMock.mockRestore();
});

it("sends the access token of the signed-in user", async () => {
	const token = makeToken(3600);
	storedUser = { id: "user-1", token };
	fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }));

	const response = await fetcher("/api/chatHistory/histories", { method: "GET" });

	expect(response).toMatchObject({ isError: false, data: { ok: true } });
	expect(fetchMock).toHaveBeenCalledTimes(1);
	expect(sentToken(fetchMock.mock.calls[0][1])).toBe(token);
});

it("refreshes an expired access token before sending the request", async () => {
	const newToken = makeToken(7200);
	storedUser = { id: "user-1", token: makeToken(-60) };
	fetchMock.mockImplementation(async (url) =>
		isRefresh(url) ? jsonResponse(200, { id: "user-1", token: newToken }) : jsonResponse(200, { ok: true }),
	);

	const response = await fetcher("/api/chatHistory/histories", { method: "GET" });

	expect(response.isError).toBe(false);
	expect(fetchMock).toHaveBeenCalledTimes(2);
	expect(isRefresh(fetchMock.mock.calls[0][0])).toBe(true);
	expect(sentToken(fetchMock.mock.calls[1][1])).toBe(newToken);
	expect(storedUser?.token).toBe(newToken);
});

it("refreshes and retries once when the server turns the token down", async () => {
	const oldToken = makeToken(3600);
	const newToken = makeToken(7200);
	storedUser = { id: "user-1", token: oldToken };
	fetchMock.mockImplementation(async (url, init) => {
		if (isRefresh(url)) {
			return jsonResponse(200, { id: "user-1", token: newToken });
		}
		return sentToken(init) === newToken ? jsonResponse(200, { ok: true }) : jsonResponse(401, "Invalid Token");
	});

	const response = await fetcher("/api/chat", { method: "POST", body: JSON.stringify({ prompt: "hi" }) });

	expect(response).toMatchObject({ isError: false, data: { ok: true } });
	expect(fetchMock).toHaveBeenCalledTimes(3);
	expect(fetchMock.mock.calls[2][1].body).toBe(JSON.stringify({ prompt: "hi" }));
});

it("signs the user out when the session cannot be refreshed", async () => {
	storedUser = { id: "user-1", token: makeToken(-60) };
	fetchMock.mockImplementation(async (url) =>
		isRefresh(url) ? jsonResponse(401, "Your session has expired.") : jsonResponse(200, { ok: true }),
	);

	const response = await fetcher("/api/chatHistory/histories", { method: "GET" });

	expect(response).toMatchObject({ isError: true, signedOut: true, error: SESSION_EXPIRED_MESSAGE });
	expect(fetchMock).toHaveBeenCalledTimes(1);
	expect(storedUser).toBeNull();
});

it("does not try to refresh for a visitor who is not signed in", async () => {
	fetchMock.mockResolvedValue(jsonResponse(401, "Invalid Token"));

	const response = await fetcher("/api/chatHistory/histories", { method: "GET" });

	expect(response).toMatchObject({ isError: true, error: "Invalid Token" });
	expect(response.isError && response.signedOut).toBeFalsy();
	expect(fetchMock).toHaveBeenCalledTimes(1);
});
