import { performance } from "node:perf_hooks";
import { Attributes, Logger, LogLevel, LogRecord, OperationResult, SerializedError, Telemetry } from "./contracts";

const MAX_CAUSE_DEPTH = 3;

/** Turns anything thrown into plain fields: `JSON.stringify(new Error("x"))` is `{}`. */
const serializeError = (error: unknown, depth = 0): SerializedError => {
	if (!(error instanceof Error)) {
		return { type: typeof error, message: typeof error === "string" ? error : String(error) };
	}
	const { code, cause } = error as Error & { code?: unknown; cause?: unknown };
	return {
		type: error.name,
		message: error.message,
		...(typeof code === "string" ? { code } : {}),
		...(error.stack ? { stack: error.stack } : {}),
		...(cause !== undefined && depth < MAX_CAUSE_DEPTH ? { cause: serializeError(cause, depth + 1) } : {}),
	};
};

const isAbortError = (error: unknown): boolean =>
	typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";

const LEVELS: LogLevel[] = ["debug", "info", "warn", "error"];

type ConsoleTelemetryOptions = {
	serviceName: string;
	/** The lowest level written. Defaults to "info". */
	level?: LogLevel;
	/** Where lines go. Defaults to the console method of the same level. */
	write?: (level: LogLevel, line: string) => void;
};

const writeToConsole = (level: LogLevel, line: string) => console[level](line);

/**
 * The agent's built-in telemetry: `LogRecord`s as JSON lines on the console, and no tracing. It needs no
 * dependencies, so the agent logs the same way whether or not another implementation is plugged in.
 */
const createConsoleTelemetry = ({
	serviceName,
	level = "info",
	write = writeToConsole,
}: ConsoleTelemetryOptions): Telemetry => {
	const threshold = LEVELS.indexOf(level);

	const emit = (recordLevel: LogLevel, message: string, attributes?: Attributes, error?: unknown) => {
		if (LEVELS.indexOf(recordLevel) < threshold) {
			return;
		}
		const record: LogRecord = {
			level: recordLevel,
			time: new Date().toISOString(),
			service: serviceName,
			msg: message,
			...attributes,
			...(error !== undefined ? { error: serializeError(error) } : {}),
		};
		write(recordLevel, JSON.stringify(record));
	};

	const logger: Logger = {
		debug: (message, attributes) => emit("debug", message, attributes),
		info: (message, attributes) => emit("info", message, attributes),
		warn: (message, attributes, error) => emit("warn", message, attributes, error),
		error: (message, attributes, error) => emit("error", message, attributes, error),
	};

	return {
		logger,
		measure: async (name, operation, attributes) => {
			const start = performance.now();
			const record = (result: OperationResult): Attributes => ({
				...attributes,
				action_name: name,
				result,
				duration_ms: Math.round((performance.now() - start) * 10) / 10,
			});
			try {
				const value = await operation();
				logger.info(name, record("SUCCESS"));
				return value;
			} catch (error) {
				if (isAbortError(error)) {
					logger.info(name, record("CANCELLED"));
				} else {
					logger.error(name, record("ERROR"), error);
				}
				throw error;
			}
		},
	};
};

export { createConsoleTelemetry, type ConsoleTelemetryOptions };
