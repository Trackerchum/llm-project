import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { createLogger } from "./createLogger";
import { createMeasure } from "./createMeasure";
import { captureLogs } from "./testing";
import { startTracing, Tracing } from "./tracing";

describe("createMeasure", () => {
	let exporter: InMemorySpanExporter;
	let tracing: Tracing;
	let logs: ReturnType<typeof captureLogs>;
	let measure: ReturnType<typeof createMeasure>;

	beforeEach(() => {
		exporter = new InMemorySpanExporter();
		tracing = startTracing({ serviceName: "test-service", exporter });
		logs = captureLogs();
		measure = createMeasure(
			createLogger({ serviceName: "test-service", destination: logs }),
			trace.getTracer("test"),
		);
	});

	afterEach(async () => {
		await tracing.shutdown();
	});

	it("returns the operation's result and records a span and a log line", async () => {
		await expect(measure("Ollama chat", async () => "reply", { model: "llama3", turns: 2 })).resolves.toBe("reply");

		const [span] = exporter.getFinishedSpans();
		expect(span.name).toBe("Ollama chat");
		expect(span.attributes).toEqual({ model: "llama3", turns: 2 });
		expect(span.status.code).toBe(SpanStatusCode.UNSET);

		const [record] = logs.records;
		expect(record).toMatchObject({
			level: "info",
			service: "test-service",
			msg: "Ollama chat",
			action_name: "Ollama chat",
			result: "SUCCESS",
			model: "llama3",
			turns: 2,
			trace_id: span.spanContext().traceId,
			span_id: span.spanContext().spanId,
		});
		expect(typeof record.duration_ms).toBe("number");
	});

	it("rethrows the original error and records it", async () => {
		const failure = new TypeError("fetch failed");

		await expect(
			measure("MCP initialize", async () => {
				throw failure;
			}),
		).rejects.toBe(failure);

		const [span] = exporter.getFinishedSpans();
		expect(span.status).toEqual({ code: SpanStatusCode.ERROR, message: "fetch failed" });
		expect(span.events.map((event) => event.name)).toEqual(["exception"]);
		expect(logs.records[0]).toMatchObject({
			level: "error",
			result: "ERROR",
			error: { type: "TypeError", message: "fetch failed" },
		});
	});

	it("treats an aborted operation as cancelled, not failed", async () => {
		const controller = new AbortController();
		controller.abort();

		await expect(measure("Ollama chat", async () => controller.signal.throwIfAborted())).rejects.toMatchObject({
			name: "AbortError",
		});

		const [span] = exporter.getFinishedSpans();
		expect(span.status.code).toBe(SpanStatusCode.UNSET);
		expect(span.attributes["operation.cancelled"]).toBe(true);
		expect(logs.records[0]).toMatchObject({ level: "info", result: "CANCELLED" });
	});

	it("nests operations measured inside another one", async () => {
		await measure("Web retrieval", () => measure("Web search (searxng)", async (): Promise<string[]> => []));

		const [inner, outer] = exporter.getFinishedSpans();
		expect(inner.parentSpanContext?.spanId).toBe(outer.spanContext().spanId);
		expect(inner.spanContext().traceId).toBe(outer.spanContext().traceId);
	});

	it("leaves out attributes that are undefined", async () => {
		await measure("Agent run", async (): Promise<null> => null, { model: undefined, stream: true });

		expect(exporter.getFinishedSpans()[0].attributes).toEqual({ stream: true });
		expect(logs.records[0]).not.toHaveProperty("model");
	});
});
