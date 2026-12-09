import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import { UserController } from "./UserController";
import { REFRESH_TOKEN_COOKIE } from "../refreshTokens";

/** Just enough of RedisClient for the user routes, kept in memory. Expiry is not simulated. */
const createFakeRedis = () => {
	const store = new Map<string, string>();
	return {
		store,
		get: vi.fn(async (key: string) => store.get(key) ?? null),
		set: vi.fn(async (key: string, value: string) => {
			store.set(key, value);
			return "OK";
		}),
		setWithExpiry: vi.fn(async (key: string, value: string) => {
			store.set(key, value);
			return "OK";
		}),
		take: vi.fn(async (key: string) => {
			const value = store.get(key) ?? null;
			store.delete(key);
			return value;
		}),
		delete: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
	};
};

const email = "test@test.com";
const password = "Password1";

describe("UserController sessions", () => {
	let redis: ReturnType<typeof createFakeRedis>;
	let server: Server;
	let baseUrl: string;

	beforeAll(async () => {
		process.env.JWT_KEY = "test-key";
		redis = createFakeRedis();
		const app = express();
		app.use(express.json());
		new UserController("/user").init(app, { redisClient: redis, mongoClient: {} } as never);
		await new Promise<void>((resolve) => {
			server = app.listen(0, "127.0.0.1", () => resolve());
		});
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		await new Promise((resolve) => server.close(resolve));
	});

	beforeEach(async () => {
		redis.store.clear();
		redis.store.set(
			email,
			JSON.stringify({
				id: "user-1",
				firstName: "Test",
				lastName: "User",
				email,
				password: await bcrypt.hash(password, 4),
			}),
		);
	});

	/** The refresh token the response set, or "" if it cleared the cookie, or undefined if it did neither. */
	const refreshCookie = (response: Response): string | undefined => {
		const cookie = response.headers.getSetCookie().find((c) => c.startsWith(`${REFRESH_TOKEN_COOKIE}=`));
		return cookie === undefined ? undefined : cookie.slice(REFRESH_TOKEN_COOKIE.length + 1).split(";")[0];
	};

	const login = () =>
		fetch(`${baseUrl}/user/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email, password }),
		});

	const refresh = (token?: string) =>
		fetch(`${baseUrl}/user/refresh`, {
			method: "POST",
			headers: token ? { Cookie: `${REFRESH_TOKEN_COOKIE}=${token}` } : {},
		});

	it("sets an httpOnly refresh token cookie for the proxy's /api/user routes on login", async () => {
		const response = await login();

		expect(response.status).toBe(200);
		const cookie = response.headers.getSetCookie().find((c) => c.startsWith(`${REFRESH_TOKEN_COOKIE}=`));
		expect(cookie).toMatch(/HttpOnly/i);
		expect(cookie).toMatch(/SameSite=Strict/i);
		expect(cookie).toMatch(/Path=\/api\/user/i);
		expect(refreshCookie(response)).toMatch(/^[A-Za-z0-9_-]{43}$/);
	});

	it("ends the browser's previous refresh token when signing in again", async () => {
		const oldToken = refreshCookie(await login());

		await fetch(`${baseUrl}/user/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Cookie: `${REFRESH_TOKEN_COOKIE}=${oldToken}` },
			body: JSON.stringify({ email, password }),
		});

		expect((await refresh(oldToken)).status).toBe(401);
	});

	it("swaps a refresh token for a new access token and a new refresh token", async () => {
		const firstToken = refreshCookie(await login());

		const response = await refresh(firstToken);

		expect(response.status).toBe(200);
		const user = await response.json();
		expect(user).toMatchObject({ id: "user-1", email, firstName: "Test", lastName: "User" });
		expect(user.password).toBeUndefined();
		expect(jwt.verify(user.token, "test-key")).toMatchObject({ id: "user-1", email });
		const secondToken = refreshCookie(response);
		expect(secondToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(secondToken).not.toBe(firstToken);
	});

	it("accepts each refresh token only once", async () => {
		const token = refreshCookie(await login());
		await refresh(token);

		const response = await refresh(token);

		expect(response.status).toBe(401);
		// Leaves the cookie alone, as another tab may have just been given a new one.
		expect(refreshCookie(response)).toBeUndefined();
	});

	it("refuses a request without a refresh token", async () => {
		const response = await refresh();

		expect(response.status).toBe(401);
	});

	it("refuses a refresh token whose user no longer exists", async () => {
		const token = refreshCookie(await login());
		redis.store.delete(email);

		const response = await refresh(token);

		expect(response.status).toBe(401);
	});

	it("ends the refresh token on logout", async () => {
		const token = refreshCookie(await login());

		const logout = await fetch(`${baseUrl}/user/logout`, {
			method: "POST",
			headers: { Cookie: `${REFRESH_TOKEN_COOKIE}=${token}` },
		});

		expect(logout.status).toBe(204);
		expect(refreshCookie(logout)).toBe("");
		expect((await refresh(token)).status).toBe(401);
	});

	it("does not store refresh tokens in plain text", async () => {
		const token = refreshCookie(await login()) as string;

		expect([...redis.store.keys()].some((key) => key.includes(token))).toBe(false);
		expect([...redis.store.values()].some((value) => value.includes(token))).toBe(false);
	});
});
