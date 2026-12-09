import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, IncomingHttpHeaders, Server } from "node:http";
import { AddressInfo } from "node:net";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { createTelemetry } from "./startTelemetry";
import { isInternalHost, isTracingConfigured } from "./tracing";
import { Telemetry } from "./types";

describe("isInternalHost", () => {
	it.each(["llm-ollama", "search-searxng", "localhost", "127.0.0.1", "[::1]", "::1"])(
		"treats %s as internal",
		(host) => expect(isInternalHost(host)).toBe(true),
	);

	it.each(["lite.duckduckgo.com", "en.wikipedia.org", "93.184.215.14", ""])("treats %s as external", (host) =>
		expect(isInternalHost(host)).toBe(false),
	);
});

describe("isTracingConfigured", () => {
	it("needs an OTLP endpoint", () => {
		expect(isTracingConfigured({})).toBe(false);
		expect(isTracingConfigured({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector:4318" })).toBe(true);
		expect(isTracingConfigured({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://collector:4318/v1/traces" })).toBe(
			true,
		);
	});

	it("can be switched off with the standard variables", () => {
		const endpoint = { OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector:4318" };
		expect(isTracingConfigured({ ...endpoint, OTEL_SDK_DISABLED: "true" })).toBe(false);
		expect(isTracingConfigured({ ...endpoint, OTEL_TRACES_EXPORTER: "none" })).toBe(false);
	});
});

describe("trace context propagation", () => {
	let server: Server;
	let received: IncomingHttpHeaders[];
	let url: string;
	let telemetry: Telemetry;
	let exporter: InMemorySpanExporter;

	beforeEach(async () => {
		received = [];
		server = createServer((request, response) => {
			received.push(request.headers);
			response.end("ok");
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
		exporter = new InMemorySpanExporter();
	});

	afterEach(async () => {
		await telemetry.shutdown();
		await new Promise((resolve) => server.close(resolve));
	});

	it("sends the active trace to internal services called with fetch", async () => {
		telemetry = createTelemetry({ serviceName: "server", env: { NODE_ENV: "test" }, tracing: { exporter } });

		await telemetry.measure("Agent run", async () => (await fetch(url)).text());

		const outer = exporter.getFinishedSpans().find((span) => span.name === "Agent run");
		expect(received[0].traceparent).toMatch(new RegExp(`^00-${outer?.spanContext().traceId}-[0-9a-f]{16}-01$`));
	});

	it("sends no trace context to hosts it should not trace", async () => {
		telemetry = createTelemetry({
			serviceName: "agent-server",
			env: { NODE_ENV: "test" },
			tracing: { exporter, traceRequestsTo: () => false },
		});

		await telemetry.measure("Web retrieval: read pages", async () => (await fetch(url)).text());

		expect(received[0].traceparent).toBeUndefined();
		expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual(["Web retrieval: read pages"]);
	});
});
