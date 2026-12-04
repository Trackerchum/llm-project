import { createConsoleTelemetry } from "./consoleTelemetry";
import { Logger, Measure, Telemetry } from "./contracts";

let current: Telemetry = createConsoleTelemetry({ serviceName: "agent-server" });

/** Makes `telemetry` the implementation behind `log` and `measure`. The composition root calls this at startup. */
const setTelemetry = (telemetry: Telemetry): void => {
	current = telemetry;
};

const getTelemetry = (): Telemetry => current;

/** Logs through the registered implementation. */
const log: Logger = {
	debug: (message, attributes) => current.logger.debug(message, attributes),
	info: (message, attributes) => current.logger.info(message, attributes),
	warn: (message, attributes, error) => current.logger.warn(message, attributes, error),
	error: (message, attributes, error) => current.logger.error(message, attributes, error),
};

/** Measures through the registered implementation. */
const measure: Measure = (name, operation, attributes) => current.measure(name, operation, attributes);

export * from "./contracts";
export { createConsoleTelemetry, type ConsoleTelemetryOptions } from "./consoleTelemetry";
export { setTelemetry, getTelemetry, log, measure };
