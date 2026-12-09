import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { createFetchPage } from "./fetchPage";
import { isPublicAddress } from "./isPublicAddress";

describe("isPublicAddress", () => {
	it.each([
		"127.0.0.1",
		"10.1.2.3",
		"172.20.0.5",
		"192.168.1.1",
		"169.254.169.254",
		"100.64.0.1",
		"0.0.0.0",
		"::1",
		"::",
		"fd00::1",
		"fe80::1",
		"::ffff:127.0.0.1",
		"::ffff:7f00:1",
		"[::1]",
		"not-an-ip",
	])("rejects %s", (address) => {
		expect(isPublicAddress(address)).toBe(false);
	});

	it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("accepts %s", (address) => {
		expect(isPublicAddress(address)).toBe(true);
	});
});

describe("createFetchPage", () => {
	let server: http.Server;
	let baseUrl: string;

	beforeAll(async () => {
		server = http.createServer((req, res) => {
			switch (req.url) {
				case "/page":
					res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
					res.end("<p>café</p>");
					return;
				case "/gzip":
					res.writeHead(200, { "Content-Type": "text/html", "Content-Encoding": "gzip" });
					res.end(zlib.gzipSync("<p>compressed</p>"));
					return;
				case "/redirect":
					res.writeHead(302, { Location: "/page" });
					res.end();
					return;
				case "/loop":
					res.writeHead(302, { Location: "/loop" });
					res.end();
					return;
				case "/pdf":
					res.writeHead(200, { "Content-Type": "application/pdf" });
					res.end("%PDF");
					return;
				case "/big":
					res.writeHead(200, { "Content-Type": "text/plain" });
					res.end("x".repeat(100_000));
					return;
				default:
					res.writeHead(404);
					res.end();
			}
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		await new Promise((resolve) => server.close(resolve));
	});

	const fetchLocal = createFetchPage({ allowPrivateAddresses: true, maxBytes: 1000 });

	it("fetches and decodes a page", async () => {
		await expect(fetchLocal(`${baseUrl}/page`)).resolves.toEqual({
			url: `${baseUrl}/page`,
			contentType: "text/html; charset=utf-8",
			body: "<p>café</p>",
		});
	});

	it("decompresses gzip", async () => {
		expect((await fetchLocal(`${baseUrl}/gzip`)).body).toBe("<p>compressed</p>");
	});

	it("follows redirects and reports the final URL", async () => {
		expect((await fetchLocal(`${baseUrl}/redirect`)).url).toBe(`${baseUrl}/page`);
	});

	it("gives up after too many redirects", async () => {
		await expect(fetchLocal(`${baseUrl}/loop`)).rejects.toThrow("Too many redirects");
	});

	it("refuses content that is not HTML or text", async () => {
		await expect(fetchLocal(`${baseUrl}/pdf`)).rejects.toThrow("Unsupported content type");
	});

	it("rejects error statuses", async () => {
		await expect(fetchLocal(`${baseUrl}/missing`)).rejects.toThrow("HTTP 404");
	});

	it("stops reading at maxBytes", async () => {
		const page = await fetchLocal(`${baseUrl}/big`);

		expect(page.body.length).toBeGreaterThanOrEqual(1000);
		expect(page.body.length).toBeLessThan(100_000);
	});

	describe("by default (untrusted URLs)", () => {
		const fetchPage = createFetchPage();

		it("refuses loopback and private IP literals", async () => {
			await expect(fetchPage("http://127.0.0.1/")).rejects.toThrow("not a public address");
			await expect(fetchPage("http://[::1]/")).rejects.toThrow("not a public address");
			await expect(fetchPage("http://169.254.169.254/latest/meta-data")).rejects.toThrow("not a public address");
		});

		it("refuses hostnames that resolve to a private address", async () => {
			await expect(fetchPage("http://localhost/")).rejects.toThrow("does not resolve to a public address");
		});

		it("refuses non-standard ports, other protocols and credentials", async () => {
			await expect(fetchPage(`${baseUrl}/page`)).rejects.toThrow("is not allowed");
			await expect(fetchPage("file:///etc/passwd")).rejects.toThrow("Unsupported protocol");
			await expect(fetchPage("http://user:pass@example.com/")).rejects.toThrow("credentials");
		});
	});
});
