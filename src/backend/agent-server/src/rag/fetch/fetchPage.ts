import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { FetchedPage, FetchPage } from "../types";
import { isPublicAddress } from "./isPublicAddress";

type FetchPageOptions = {
	timeoutMs?: number;
	/** Bytes of (decompressed) body to read; the rest of the page is dropped. */
	maxBytes?: number;
	maxRedirects?: number;
	/** Only for tests: allow loopback and private addresses. */
	allowPrivateAddresses?: boolean;
};

const ACCEPTED_TYPES = ["text/html", "application/xhtml+xml", "text/plain"];
const ALLOWED_PORTS = ["", "80", "443"];
const USER_AGENT = "Mozilla/5.0 (compatible; agent-server/0.1; +https://github.com/)";

class FetchPageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "FetchPageError";
	}
}

/**
 * A dns.lookup that refuses to resolve to a non-public address. Doing the check here, at connection time, means a
 * hostname cannot pass a check and then resolve somewhere else (DNS rebinding).
 */
const createPublicOnlyLookup =
	(allowPrivate: boolean): net.LookupFunction =>
	(hostname, options, callback) => {
		dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
			if (error) {
				callback(error, "", 0);
				return;
			}
			const usable = allowPrivate ? addresses : addresses.filter((entry) => isPublicAddress(entry.address));
			if (!usable.length) {
				callback(new FetchPageError(`${hostname} does not resolve to a public address`), "", 0);
				return;
			}
			if (options.all) {
				(callback as unknown as (error: null, addresses: dns.LookupAddress[]) => void)(null, usable);
			} else {
				callback(null, usable[0].address, usable[0].family);
			}
		});
	};

const checkUrl = (url: URL, allowPrivate: boolean) => {
	if (url.protocol !== "http:" && url.protocol !== "https:") {
		throw new FetchPageError(`Unsupported protocol ${url.protocol}`);
	}
	if (url.username || url.password) {
		throw new FetchPageError("URLs with credentials are not fetched");
	}
	if (!allowPrivate && !ALLOWED_PORTS.includes(url.port)) {
		throw new FetchPageError(`Port ${url.port} is not allowed`);
	}
	// Node does not call `lookup` for IP literals, so check those here.
	const hostname = url.hostname.replace(/^\[|\]$/g, "");
	if (!allowPrivate && net.isIP(hostname) && !isPublicAddress(hostname)) {
		throw new FetchPageError(`${hostname} is not a public address`);
	}
};

const decompress = (response: http.IncomingMessage): Readable => {
	switch ((response.headers["content-encoding"] ?? "").toLowerCase()) {
		case "gzip":
		case "x-gzip":
			return response.pipe(zlib.createGunzip());
		case "deflate":
			return response.pipe(zlib.createInflate());
		case "br":
			return response.pipe(zlib.createBrotliDecompress());
		default:
			return response;
	}
};

const decode = (bytes: Buffer, contentType: string): string => {
	const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1];
	try {
		return new TextDecoder(charset ?? "utf-8").decode(bytes);
	} catch {
		return new TextDecoder("utf-8").decode(bytes);
	}
};

type Hop = { redirect: string } | { page: FetchedPage };

/** One request: resolves with the page, or the Location of a redirect. */
const requestOnce = (url: URL, lookup: net.LookupFunction, maxBytes: number, signal: AbortSignal): Promise<Hop> =>
	new Promise<Hop>((resolve, reject) => {
		const client = url.protocol === "https:" ? https : http;
		const request = client.get(
			url,
			{
				lookup,
				signal,
				headers: {
					"User-Agent": USER_AGENT,
					Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
					"Accept-Encoding": "gzip, deflate, br",
					"Accept-Language": "en;q=0.9, *;q=0.5",
				},
			},
			(response) => {
				const status = response.statusCode ?? 0;
				if (status >= 300 && status < 400 && response.headers.location) {
					response.resume();
					resolve({ redirect: response.headers.location });
					return;
				}
				if (status < 200 || status >= 300) {
					response.resume();
					reject(new FetchPageError(`HTTP ${status}`));
					return;
				}
				const contentType = String(response.headers["content-type"] ?? "text/html");
				if (!ACCEPTED_TYPES.some((type) => contentType.toLowerCase().startsWith(type))) {
					response.destroy();
					reject(new FetchPageError(`Unsupported content type ${contentType}`));
					return;
				}

				const body = decompress(response);
				const chunks: Buffer[] = [];
				let size = 0;
				let finished = false;
				const finish = () => {
					if (finished) {
						return;
					}
					finished = true;
					resolve({
						page: { url: url.toString(), contentType, body: decode(Buffer.concat(chunks), contentType) },
					});
				};
				body.on("data", (chunk: Buffer) => {
					if (finished) {
						return;
					}
					chunks.push(chunk);
					size += chunk.length;
					if (size >= maxBytes) {
						// Enough of the page: keep what we have and stop downloading.
						finish();
						response.destroy();
					}
				});
				body.on("end", finish);
				body.on("error", (error) => {
					if (!finished) {
						reject(error);
					}
				});
			},
		);
		request.on("error", reject);
	});

/**
 * Creates a fetcher for pages linked from search results. Those URLs are untrusted, so it only connects to public
 * internet addresses on the standard ports (never to the services on the agent's own networks), follows a few
 * redirects (checking each), only reads HTML and plain text, and caps the size and time spent on each page.
 */
const createFetchPage = (options: FetchPageOptions = {}): FetchPage => {
	const { timeoutMs = 6000, maxBytes = 1_500_000, maxRedirects = 4, allowPrivateAddresses = false } = options;
	const lookup = createPublicOnlyLookup(allowPrivateAddresses);

	return async (rawUrl, signal) => {
		const timeout = AbortSignal.timeout(timeoutMs);
		const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
		let url = new URL(rawUrl);

		for (let hop = 0; hop <= maxRedirects; hop++) {
			checkUrl(url, allowPrivateAddresses);
			const result = await requestOnce(url, lookup, maxBytes, combined);
			if ("page" in result) {
				return result.page;
			}
			url = new URL(result.redirect, url);
		}
		throw new FetchPageError("Too many redirects");
	};
};

export { createFetchPage, FetchPageError, type FetchPageOptions };
