import { randomBytes } from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { readAccessToken, verifyToken } from "@Shared/middleware/verifyToken";

/**
 * Whose chats a request works with: a signed-in user's (kept in MongoDB), or an anonymous browser session's (kept in
 * Redis for a limited time, see `config/anonymousChats.ts`).
 */
export type ChatOwner = { kind: "user"; userId: string } | { kind: "anonymous"; sessionId: string };

export const ANONYMOUS_SESSION_COOKIE = "anonymous_session";

/** 32 random bytes, base64url-encoded. Anything else in the cookie is ignored and replaced. */
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const readCookie = (req: Request, name: string): string | undefined => {
	for (const part of (req.headers.cookie ?? "").split(";")) {
		const separator = part.indexOf("=");
		if (separator !== -1 && part.slice(0, separator).trim() === name) {
			return part.slice(separator + 1).trim();
		}
	}
	return undefined;
};

/** The anonymous session id in the request's cookie, if it has a well-formed one. */
const readAnonymousSessionId = (req: Request): string | undefined => {
	const sessionId = readCookie(req, ANONYMOUS_SESSION_COOKIE);
	return sessionId && SESSION_ID_PATTERN.test(sessionId) ? sessionId : undefined;
};

/** Options for setting and clearing the anonymous session cookie, which must match for clearing to work. */
export const anonymousSessionCookieOptions = (req: Request) => ({
	httpOnly: true,
	sameSite: "lax" as const,
	secure: req.secure || req.headers["x-forwarded-proto"] === "https",
	path: "/",
});

const startAnonymousSession = (req: Request, res: Response): string => {
	const sessionId = randomBytes(32).toString("base64url");
	// No expiry, so the browser drops it when it closes. The chats it points at expire on their own in Redis.
	res.cookie(ANONYMOUS_SESSION_COOKIE, sessionId, anonymousSessionCookieOptions(req));
	return sessionId;
};

/**
 * Sets `res.locals.chatOwner`. A request with an access token must carry a valid one and is the signed-in user's.
 * A request without one belongs to the browser's anonymous session, which is started (with a cookie) if needed.
 *
 * A signed-in request that still carries an anonymous session cookie (the user has just signed in) also gets
 * `res.locals.leftoverAnonymousSessionId`, for `claimAnonymousChats` to move that session's chats into the account.
 */
export const identifyChatOwner = (req: Request, res: Response, next: NextFunction) => {
	if (readAccessToken(req)) {
		return verifyToken(req, res, () => {
			const decoded = (res.locals.user ?? {}) as { id?: string; sub?: string };
			const userId = `${decoded.id ?? decoded.sub ?? ""}`.trim();
			if (!userId) {
				return res.status(403).json({ ok: false, error: "Authenticated user id missing from token." });
			}
			res.locals.chatOwner = { kind: "user", userId } satisfies ChatOwner;
			res.locals.leftoverAnonymousSessionId = readAnonymousSessionId(req);
			return next();
		});
	}

	const sessionId = readAnonymousSessionId(req) ?? startAnonymousSession(req, res);
	res.locals.chatOwner = { kind: "anonymous", sessionId } satisfies ChatOwner;
	return next();
};

/** The owner set by `identifyChatOwner`, which must run first. */
export const getChatOwner = (res: Response): ChatOwner => {
	const owner = res.locals.chatOwner as ChatOwner | undefined;
	if (!owner) {
		throw new Error("identifyChatOwner must run before getChatOwner.");
	}
	return owner;
};
