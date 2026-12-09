import { describe, expect, it } from "vitest";
import { createLogger } from "./createLogger";
import { captureLogs } from "./testing";

describe("createLogger", () => {
	it("writes one JSON record per call with the level, service, message and attributes", () => {
		const logs = captureLogs();
		const logger = createLogger({ serviceName: "agent-server", destination: logs });

		logger.info("Listening", { port: 7001 });

		expect(logs.records).toHaveLength(1);
		const [record] = logs.records;
		expect(record).toMatchObject({ level: "info", service: "agent-server", msg: "Listening", port: 7001 });
		expect(new Date(record.time as string).toISOString()).toBe(record.time);
		expect(record).not.toHaveProperty("trace_id");
	});

	it("serialises an error with its message and stack", () => {
		const logs = captureLogs();
		const logger = createLogger({ serviceName: "server", destination: logs });

		logger.error("Shutdown failed", { signal: "SIGTERM" }, new Error("Mongo did not close"));

		expect(logs.records[0]).toMatchObject({
			level: "error",
			signal: "SIGTERM",
			error: { type: "Error", message: "Mongo did not close" },
		});
		expect((logs.records[0].error as { stack: string }).stack).toContain("Mongo did not close");
	});

	it("leaves out records below its level", () => {
		const logs = captureLogs();
		const logger = createLogger({ serviceName: "server", level: "warn", destination: logs });

		logger.debug("noise");
		logger.info("noise");
		logger.warn("kept");

		expect(logs.records.map((record) => record.msg)).toEqual(["kept"]);
	});
});
