import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from "vitest";
import { isTokenExpired, refreshSession, signOut, subscribeToSession } from "./session";
import { userCookieKey } from "../helpers/constants";
import { makeToken } from "./testTokens";

const jsonResponse = (status: number, body: unknown) =>
	new Response(typeof body === "string" ? body : JSON.stringify(body), {
		status,
		headers: { "Content-Type": typeof body === "string" ? "text/html" : "application/json" },
	});

let cookieStore: { get: Mock; set: Mock; delete: Mock };
let fetchMock: MockInstance;

beforeEach(() => {
	cookieStore = {
		get: vi.fn().mockResolvedValue(null),
		set: vi.fn().mockResolvedValue(undefined),
		delete: vi.fn().mockResolvedValue(undefined),
	};
	Object.defineProperty(window, "cookieStore", { configurable: true, value: cookieStore });
	fetchMock = vi.spyOn(window, "fetch");
});

afterEach(() => {
	fetchMock.mockRestore();
});

describe("isTokenExpired", () => {
	it("is false for a token with time left", () => {
		expect(isTokenExpired(makeToken(3600))).toBe(false);
	});

	it("is true for a token past its expiry", () => {
		expect(isTokenExpired(makeToken(-60))).toBe(true);
	});

	it("is true for a token about to expire", () => {
		expect(isTokenExpired(makeToken(10))).toBe(true);
	});

	it("leaves a token it cannot read to the server", () => {
		expect(isTokenExpired("not a jwt")).toBe(false);
	});
});

describe("refreshSession", () => {
	it("stores the refreshed user and tells listeners", async () => {
		const user = { id: "user-1", email: "test@test.com", token: makeToken(7200) };
		fetchMock.mockResolvedValue(jsonResponse(200, user));
		const onRefreshed = vi.fn();
		const unsubscribe = subscribeToSession({ onRefreshed });

		const outcome = await refreshSession();
		unsubscribe();

		expect(outcome).toEqual({ kind: "refreshed", user });
		expect(cookieStore.set).toHaveBeenCalledWith(userCookieKey, JSON.stringify(user));
		expect(onRefreshed).toHaveBeenCalledWith(user);
	});

	it("shares one request between callers, as a refresh token works only once", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, { email: "test@test.com", token: makeToken(7200) }));

		await Promise.all([refreshSession(), refreshSession(), refreshSession()]);

		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("signs the user out when the refresh token is turned down", async () => {
		fetchMock.mockResolvedValue(jsonResponse(401, "Your session has expired. Please log in again."));
		const onExpired = vi.fn();
		const unsubscribe = subscribeToSession({ onExpired });

		const outcome = await refreshSession();
		unsubscribe();

		expect(outcome).toEqual({ kind: "signedOut" });
		expect(cookieStore.delete).toHaveBeenCalledWith(userCookieKey);
		expect(onExpired).toHaveBeenCalledTimes(1);
	});

	it("keeps the user signed in when the identity server is unavailable", async () => {
		fetchMock.mockResolvedValue(jsonResponse(502, "Bad Gateway"));
		const onExpired = vi.fn();
		const unsubscribe = subscribeToSession({ onExpired });

		const outcome = await refreshSession();
		unsubscribe();

		expect(outcome).toEqual({ kind: "unavailable" });
		expect(cookieStore.delete).not.toHaveBeenCalled();
		expect(onExpired).not.toHaveBeenCalled();
	});
});

describe("signOut", () => {
	it("forgets the user and ends the refresh token on the server", async () => {
		fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

		await signOut();

		expect(cookieStore.delete).toHaveBeenCalledWith(userCookieKey);
		expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/user\/logout$/);
	});
});
