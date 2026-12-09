import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import { parseJsonBody } from "./parseJsonBody";

describe("parseJsonBody", () => {
	let server: Server;
	let baseUrl: string;

	beforeAll(async () => {
		const app = express();
		app.use(parseJsonBody(1024));
		app.post("/echo", (req, res) => res.json({ ok: true, body: req.body }));
		await new Promise<void>((resolve) => {
			server = app.listen(0, "127.0.0.1", () => resolve());
		});
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	const post = (body: string) =>
		fetch(`${baseUrl}/echo`, { method: "POST", headers: { "Content-Type": "application/json" }, body });

	it("parses JSON bodies within the limit", async () => {
		const response = await post(JSON.stringify({ prompt: "hi" }));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true, body: { prompt: "hi" } });
	});

	it("turns down a body over the limit with a 413 and a readable JSON error", async () => {
		const response = await post(JSON.stringify({ images: ["A".repeat(2048)] }));
		expect(response.status).toBe(413);
		expect(response.headers.get("content-type")).toContain("application/json");
		const body = await response.json();
		expect(body.ok).toBe(false);
		expect(body.error).toMatch(/too large to send/);
	});

	it("turns down a body that isn't JSON with a 400 and a JSON error", async () => {
		const response = await post("{not json");
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ ok: false, error: "The request body is not valid JSON." });
	});
});
