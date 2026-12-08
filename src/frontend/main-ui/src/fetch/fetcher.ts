import { isTokenExpired, readStoredUser, refreshSession, SESSION_EXPIRED_MESSAGE } from "../auth/session";
import { ServerOptions } from "../types/cookieHandling";

type FetcherResponse<T> =
	| { isError: false; data: T; headers: Headers }
	| {
			isError: true;
			error: string | Error;
			headers: Headers;
			/**
			 * The user's session expired and could not be refreshed, so they have been signed out (and are being sent to
			 * the home page with a message saying so). No need to report this error as well.
			 */
			signedOut?: boolean;
	  };

const signedOutResponse = <T>(): FetcherResponse<T> => ({
	isError: true,
	error: SESSION_EXPIRED_MESSAGE,
	headers: new Headers(),
	signedOut: true,
});

const send = (url: string, options: RequestInit, serverOptions: ServerOptions | undefined, token?: string) => {
	const headers = new Headers(options.headers);

	for (const [name, value] of Object.entries(serverOptions?.req?.headers ?? {})) {
		if (typeof value === "string") {
			headers.set(name, value);
		}
	}
	if (token) {
		headers.set("x-access-token", token);
	}

	if (!headers.has("Accept")) {
		headers.set("Accept", "application/json, text/event-stream");
	}

	const hasBody = options.body !== undefined && options.body !== null;
	if (hasBody && !headers.has("Content-Type")) {
		headers.set("Content-Type", "application/json");
	}

	return fetch(url, { ...options, headers });
};

/**
 * What to retry a request with after the server turned down `rejectedToken`: a newer access token, `null` if the
 * session could not be refreshed and the user has been signed out, or `undefined` if no new token can be had right now.
 */
const tokenAfterRejection = async (rejectedToken: string): Promise<string | null | undefined> => {
	// Another tab may have refreshed the session already.
	const storedToken = (await readStoredUser())?.token;
	if (storedToken && storedToken !== rejectedToken && !isTokenExpired(storedToken)) {
		return storedToken;
	}

	const outcome = await refreshSession();
	if (outcome.kind === "signedOut") {
		return null;
	}
	return outcome.kind === "refreshed" ? outcome.user.token : undefined;
};

const fetcher = async <T>(
	url: string,
	options: RequestInit,
	serverOptions?: ServerOptions,
): Promise<FetcherResponse<T>> => {
	let token = (await readStoredUser())?.token;

	// Refresh an expired access token before sending it, rather than wait for the server to turn it down.
	if (token && isTokenExpired(token)) {
		const outcome = await refreshSession();
		if (outcome.kind === "signedOut") {
			return signedOutResponse();
		}
		if (outcome.kind === "refreshed") {
			token = outcome.user.token;
		}
	}

	let response = await send(url, options, serverOptions, token);

	// The server can still turn the token down, e.g. if the clock here is off. Refresh it and try once more.
	if (response.status === 401 && token) {
		const newToken = await tokenAfterRejection(token);
		if (newToken === null) {
			return signedOutResponse();
		}
		if (newToken) {
			response = await send(url, options, serverOptions, newToken);
		}
	}

	let error: Error | string;

	if (response.ok) {
		try {
			const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
			let data: T;

			if (contentType.includes("text/event-stream")) {
				data = response.body as T;
			} else if (contentType.startsWith("image/")) {
				data = (await response.blob()) as T;
			} else if (contentType.includes("application/json")) {
				data = (await response.json()) as T;
			} else {
				data = (await response.text()) as T;
			}

			return { data, isError: false, headers: response.headers };
		} catch (err) {
			error = err as Error;
		}
	} else {
		try {
			error = await response.clone().json();
		} catch (e) {
			error = await response.text();
		}
	}

	return { error, isError: true, headers: response.headers };
};

export { fetcher, type FetcherResponse };
