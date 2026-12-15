import { randomBytes } from "node:crypto";
import { Request } from "express";
import { readCookie } from "./readCookie";

/** 32 random bytes, base64url-encoded. */
const COOKIE_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** A new random secret to keep in a cookie, such as a session id or refresh token. */
export const newCookieSecret = (): string => randomBytes(32).toString("base64url");

/** The secret in the request's cookie called `name`, if it is shaped like one from `newCookieSecret`. */
export const readCookieSecret = (req: Request, name: string): string | undefined => {
	const secret = readCookie(req, name);
	return secret && COOKIE_SECRET_PATTERN.test(secret) ? secret : undefined;
};
