import { createHash, randomBytes } from "node:crypto";
import { Request, Response } from "express";
import { RedisClient } from "@Shared/clients/redisClient";
import { readCookie } from "@Shared/helpers/readCookie";

/**
 * Refresh tokens keep a user signed in after their short-lived access token (a JWT) expires. Each one is a random
 * string, kept in an httpOnly cookie the page's scripts cannot read, and is good for one use: exchanging it for a new
 * access token also replaces it with a new refresh token. Redis holds only a hash of each token, mapped to the email
 * of the user it signs in, and drops it once it has gone unused for `REFRESH_TOKEN_TTL_SECONDS`.
 */

export const REFRESH_TOKEN_COOKIE = "refresh_token";

/** How long a refresh token lasts unused. Each use replaces it with a new one, so an active user stays signed in. */
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

/**
 * Only the identity server's own routes need the cookie. Browsers reach them through the NGINX proxy under /api/user,
 * which is what the cookie's path has to match.
 */
const REFRESH_TOKEN_COOKIE_PATH = "/api/user";

/** 32 random bytes, base64url-encoded. Anything else in the cookie is ignored. */
const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const redisKey = (token: string) => `refresh_token:${createHash("sha256").update(token).digest("hex")}`;

/** Options for setting and clearing the cookie, which must match for clearing to work. */
const cookieOptions = (req: Request) => ({
	httpOnly: true,
	sameSite: "strict" as const,
	secure: req.secure,
	path: REFRESH_TOKEN_COOKIE_PATH,
});

const readRefreshToken = (req: Request): string | undefined => {
	const token = readCookie(req, REFRESH_TOKEN_COOKIE);
	return token && REFRESH_TOKEN_PATTERN.test(token) ? token : undefined;
};

/**
 * Starts a new refresh token for the user with this email and sends it to the browser in the cookie, in place of any
 * refresh token the browser already had (which stops working).
 */
export const issueRefreshToken = async (redisClient: RedisClient, req: Request, res: Response, email: string) => {
	const previousToken = readRefreshToken(req);
	if (previousToken) {
		await redisClient.delete(redisKey(previousToken));
	}
	const token = randomBytes(32).toString("base64url");
	await redisClient.setWithExpiry(redisKey(token), email, REFRESH_TOKEN_TTL_SECONDS);
	res.cookie(REFRESH_TOKEN_COOKIE, token, { ...cookieOptions(req), maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000 });
};

/**
 * Uses up the request's refresh token: returns the email of the user it signs in, or null if there is no valid one.
 * Of several requests racing with the same token, only one gets the email.
 */
export const takeRefreshToken = async (redisClient: RedisClient, req: Request): Promise<string | null> => {
	const token = readRefreshToken(req);
	return token ? redisClient.take(redisKey(token)) : null;
};

/** Ends the request's refresh token, if it has one, and tells the browser to drop the cookie. */
export const revokeRefreshToken = async (redisClient: RedisClient, req: Request, res: Response) => {
	const token = readRefreshToken(req);
	if (token) {
		await redisClient.delete(redisKey(token));
	}
	res.clearCookie(REFRESH_TOKEN_COOKIE, cookieOptions(req));
};
