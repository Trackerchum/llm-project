import { afterEach, describe, expect, it } from "vitest";
import { createConsoleTelemetry } from "./consoleTelemetry";
import { LogLevel, LogRecord, Telemetry } from "./contracts";
import { getTelemetry, log, measure, setTelemetry } from "./index";

const captureConsoleTelemetry = (level?: LogLevel) => {
	const records: LogRecord[] = [];
	const telemetry = createConsoleTelemetry({
		serviceName: "agent-server",
		level,
		write: (_level, line) => records.push(JSON.parse(line)),
	});
	return { telemetry, records };
};

describe("createConsoleTelemetry", () => {
	it("writes a log record as one JSON line", () => {
		const { telemetry, records } = captureConsoleTelemetry();

		telemetry.logger.warn("Web search plan unreadable", { mode: "auto" });

		expect(records).toEqual([
			{
				level: "warn",
				time: expect.any(String),
				service: "agent-server",
				msg: "Web search plan unreadable",
				mode: "auto",
			},
		]);
	});

	it("measures a successful operation and returns its result", async () => {
		const { telemetry, records } = captureConsoleTelemetry();

		await expect(telemetry.measure("Ollama chat", async () => 42, { model: "llama3" })).resolves.toBe(42);

		expect(records[0]).toMatchObject({
			level: "info",
			msg: "Ollama chat",
			action_name: "Ollama chat",
			result: "SUCCESS",
			model: "llama3",
		});
		expect(typeof records[0].duration_ms).toBe("number");
	});

	it("rethrows a failure unchanged and logs its message and stack", async () => {
		const { telemetry, records } = captureConsoleTelemetry();
		const failure = new TypeError("fetch failed");

		await expect(
			telemetry.measure("MCP initialize (utility)", async () => {
				throw failure;
			}),
		).rejects.toBe(failure);

		expect(records[0]).toMatchObject({
			level: "error",
			result: "ERROR",
			error: { type: "TypeError", message: "fetch failed", stack: expect.stringContaining("fetch failed") },
		});
	});

	it("reports an aborted operation as cancelled", async () => {
		const { telemetry, records } = captureConsoleTelemetry();
		const controller = new AbortController();
		controller.abort();

		await expect(
			telemetry.measure("Ollama chat", async () => controller.signal.throwIfAborted()),
		).rejects.toMatchObject({ name: "AbortError" });

		expect(records[0]).toMatchObject({ level: "info", result: "CANCELLED" });
	});

	it("leaves out records below its level", () => {
		const { telemetry, records } = captureConsoleTelemetry("warn");

		telemetry.logger.info("noise");
		telemetry.logger.error("kept");

		expect(records.map((record) => record.msg)).toEqual(["kept"]);
	});
});

describe("setTelemetry", () => {
	const original = getTelemetry();
	afterEach(() => setTelemetry(original));

	it("switches the implementation behind log and measure", async () => {
		const calls: string[] = [];
		const fake: Telemetry = {
			logger: {
				debug: (message) => calls.push(`debug ${message}`),
				info: (message) => calls.push(`info ${message}`),
				warn: (message) => calls.push(`warn ${message}`),
				error: (message) => calls.push(`error ${message}`),
			},
			measure: async (name, operation) => {
				calls.push(`measure ${name}`);
				return operation();
			},
		};

		setTelemetry(fake);
		log.info("Listening");
		await expect(measure("Ollama generate", async () => "text")).resolves.toBe("text");

		expect(calls).toEqual(["info Listening", "measure Ollama generate"]);
	});
});
