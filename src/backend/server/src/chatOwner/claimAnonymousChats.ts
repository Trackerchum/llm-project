import { NextFunction, Request, Response } from "express";
import type { MongoClient } from "@Shared/clients/mongoClient";
import type { RedisClient } from "@Shared/clients/redisClient";
import { measure } from "@Shared/logging";
import { moveAnonymousChatsToUser } from "./chatHistoryStore";
import { ANONYMOUS_SESSION_COOKIE, anonymousSessionCookieOptions, getChatOwner } from "./identifyChatOwner";

/**
 * Runs after `identifyChatOwner`. When a signed-in user's request still carries the anonymous session they were
 * chatting in before signing in (or signing up), moves that session's chats into their account and ends the session.
 *
 * This happens on the user's first chat request after signing in, so their earlier chats are already in the list it
 * returns. If moving fails the request carries on regardless, and the cookie is kept so the next request retries.
 */
export const claimAnonymousChats =
	(clients: { mongoClient: MongoClient; redisClient: RedisClient }) =>
	async (req: Request, res: Response, next: NextFunction) => {
		const owner = getChatOwner(res);
		const sessionId = res.locals.leftoverAnonymousSessionId as string | undefined;
		if (owner.kind !== "user" || !sessionId) {
			return next();
		}

		try {
			await measure("Move anonymous chats to user", () =>
				moveAnonymousChatsToUser(clients, sessionId, owner.userId),
			);
			res.clearCookie(ANONYMOUS_SESSION_COOKIE, anonymousSessionCookieOptions(req));
		} catch {
			// Already logged; keep the cookie so the next request tries again.
		}
		return next();
	};
