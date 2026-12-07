import { User } from "../models/user";
import { userCookieKey } from "../helpers/constants";

/**
 * The signed-in user's session. Their access token (a JWT in the user cookie) is short-lived; when it expires, the
 * identity server swaps the refresh token in an httpOnly cookie for a new one. If that fails too, the user has to sign
 * in again, and listeners hear about it through `onExpired`.
 */

export const SESSION_EXPIRED_MESSAGE = "Your session has expired, so you've been signed out. Please log in again.";

type SessionListener = {
	/** The session was refreshed: here is the user with their new access token. */
	onRefreshed?: (user: User) => void;
	/** The session could not be refreshed and the user has been signed out. */
	onExpired?: () => void;
};

const listeners = new Set<SessionListener>();

/** Returns a function that unsubscribes. */
export const subscribeToSession = (listener: SessionListener): (() => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const readStoredUser = async (): Promise<User | null> => {
	const cookie = await window.cookieStore.get(userCookieKey);
	if (!cookie?.value) {
		return null;
	}
	try {
		return JSON.parse(cookie.value) as User;
	} catch {
		return null;
	}
};

/** A token this close to expiring is refreshed before it is sent, rather than sent only to be turned away. */
const EXPIRY_LEEWAY_MS = 30_000;

/** When the token expires, in milliseconds since the epoch, or undefined if it does not say. */
const readTokenExpiry = (token: string): number | undefined => {
	try {
		const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
		const { exp } = JSON.parse(atob(payload));
		return typeof exp === "number" ? exp * 1000 : undefined;
	} catch {
		return undefined;
	}
};

/** Whether the access token has expired, or is about to. A token that does not say when it expires is left to the server. */
export const isTokenExpired = (token: string, now = Date.now()): boolean => {
	const expiry = readTokenExpiry(token);
	return expiry !== undefined && expiry - EXPIRY_LEEWAY_MS <= now;
};

export type RefreshOutcome =
	| { kind: "refreshed"; user: User }
	/** The refresh token was missing, used or expired, so the user has been signed out. */
	| { kind: "signedOut" }
	/** The identity server could not be reached or failed. The user is still signed in; try again later. */
	| { kind: "unavailable" };

const requestRefresh = async (): Promise<RefreshOutcome> => {
	let response: Response;
	try {
		response = await fetch(new URL("/api/user/refresh", window.location.origin), {
			method: "POST",
			headers: { Accept: "application/json" },
		});
	} catch {
		return { kind: "unavailable" };
	}

	if (response.status === 401) {
		await window.cookieStore.delete(userCookieKey);
		listeners.forEach((listener) => listener.onExpired?.());
		return { kind: "signedOut" };
	}
	if (!response.ok) {
		return { kind: "unavailable" };
	}

	try {
		const user = (await response.json()) as User;
		await window.cookieStore.set(userCookieKey, JSON.stringify(user));
		listeners.forEach((listener) => listener.onRefreshed?.(user));
		return { kind: "refreshed", user };
	} catch {
		return { kind: "unavailable" };
	}
};

let refreshInFlight: Promise<RefreshOutcome> | null = null;

/**
 * Gets a new access token with the refresh token cookie, and stores it. Calls made while a refresh is under way share
 * it: each refresh token works only once, so a second request with the same one would fail and sign the user out.
 */
export const refreshSession = (): Promise<RefreshOutcome> => {
	refreshInFlight ??= requestRefresh().finally(() => {
		refreshInFlight = null;
	});
	return refreshInFlight;
};

/** Signs the user out here and ends their refresh token on the identity server. */
export const signOut = async () => {
	await window.cookieStore.delete(userCookieKey);
	try {
		await fetch(new URL("/api/user/logout", window.location.origin), { method: "POST" });
	} catch {
		// The refresh token stays valid until it expires, but nothing in this browser holds an access token any more.
	}
};
