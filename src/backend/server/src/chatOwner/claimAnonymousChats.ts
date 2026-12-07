import { NextFunction, Request, Response } from "express";
import type { MongoClient } from "@Shared/clients/mongoClient";
import type { RedisClient } from "@Shared/clients/redisClient";
import { measure } from "@Shared/logging";
import { moveAnonymousChatsToUser } from "./chatHistoryStore";
import { ANONYMOUS_SESSION_COOKIE, anonymousSessionCookieOptions, getChatOwner } from "./identifyChatOwner";

/**
 * Moves under way, by anonymous session. The browser often sends several requests at once just after signing in
 * (the chat list, a message). Only one of them can take the session's chats, so the others wait for it to finish:
 * otherwise they would carry on while the chats are still being saved, and list the account without them.
 */
const movesInProgress = new Map<string, Promise<number>>();

const moveOnce = (
	clients: { mongoClient: MongoClient; redisClient: RedisClient },
	sessionId: string,
	userId: string,
): Promise<number> => {
	let move = movesInProgress.get(sessionId);
	if (move === undefined) {
		move = measure("Move anonymous chats to user", () =>
			moveAnonymousChatsToUser(clients, sessionId, userId),
		).finally(() => movesInProgress.delete(sessionId));
		movesInProgress.set(sessionId, move);
	}
	return move;
};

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
			await moveOnce(clients, sessionId, owner.userId);
			res.clearCookie(ANONYMOUS_SESSION_COOKIE, anonymousSessionCookieOptions(req));
		} catch {
			// Already logged; keep the cookie so the next request tries again.
		}
		return next();
	};
