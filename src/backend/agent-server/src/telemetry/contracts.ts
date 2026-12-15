/**
 * What the agent needs from logging and tracing, as types only (no dependencies), like `../contracts`.
 *
 * The harness depends on these and nothing else, so the implementation can be switched without touching it:
 * `consoleTelemetry` (built in, JSON lines on the console) is the default, and `instrumentation.ts` plugs in
 * `@untitled-llm-project/telemetry` (OpenTelemetry tracing and pino logs). Anything that satisfies `Telemetry` works,
 * such as another vendor's SDK or a fake in tests; register it with `setTelemetry`.
 */

/** A value a log record or span can carry: the types OpenTelemetry attributes allow, so every backend can store it. */
export type AttributeValue = string | number | boolean | string[] | number[] | boolean[];

/** Extra fields for a log record or span. Undefined values are left out. */
export type Attributes = Record<string, AttributeValue | undefined>;

export type LogLevel = "debug" | "info" | "warn" | "error";

// dry-ignore: the same shape as @untitled-llm-project/telemetry's, kept here on purpose (see above).
export interface Logger {
	debug(message: string, attributes?: Attributes): void;
	info(message: string, attributes?: Attributes): void;
	warn(message: string, attributes?: Attributes, error?: unknown): void;
	error(message: string, attributes?: Attributes, error?: unknown): void;
}

/**
 * Runs `operation` as a named, timed unit of work and records how it went (an `OperationRecord`, and a span where
 * the implementation traces). Whatever `operation` resolves to is returned, and whatever it throws is rethrown
 * unchanged, so wrapping a call in `measure` never changes its behaviour.
 */
export type Measure = <T>(name: string, operation: () => Promise<T>, attributes?: Attributes) => Promise<T>;

export interface Telemetry {
	logger: Logger;
	measure: Measure;
	/** Flushes anything buffered. Called once, when the process shuts down. */
	shutdown?(): Promise<void>;
}

/** How a measured operation ended. An aborted operation (the caller cancelled it) is not an error. */
export type OperationResult = "SUCCESS" | "ERROR" | "CANCELLED";

// dry-ignore: the same shape as @untitled-llm-project/telemetry's, kept here on purpose (see above).
/** An error as it is written to the logs. */
export type SerializedError = {
	type: string;
	message: string;
	code?: string;
	stack?: string;
	cause?: SerializedError;
};

/**
 * The fields every implementation writes for a measured operation, alongside the attributes passed in, so log
 * queries and dashboards keep working whichever implementation is plugged in.
 */
export type OperationRecord = {
	action_name: string;
	result: OperationResult;
	duration_ms: number;
	error?: SerializedError;
};

/**
 * One log line: `{ level, time, service, msg, ...attributes, error? }`, plus `trace_id` and `span_id` where the
 * implementation traces.
 */
export type LogRecord = {
	level: LogLevel;
	/** ISO 8601. */
	time: string;
	service: string;
	msg: string;
	trace_id?: string;
	span_id?: string;
	error?: SerializedError;
	[attribute: string]: AttributeValue | SerializedError | undefined;
};
