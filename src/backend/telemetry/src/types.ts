/**
 * The contracts this package implements. They are plain types with no dependencies, so a service can define the same
 * shapes itself (as agent-server does) and swap this implementation for another without touching its callers.
 */

/** A value a log record or span can carry: the types OpenTelemetry attributes allow, so every backend can store it. */
export type AttributeValue = string | number | boolean | string[] | number[] | boolean[];

/** Extra fields for a log record or span. Undefined values are left out. */
export type Attributes = Record<string, AttributeValue | undefined>;

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
	debug(message: string, attributes?: Attributes): void;
	info(message: string, attributes?: Attributes): void;
	warn(message: string, attributes?: Attributes, error?: unknown): void;
	error(message: string, attributes?: Attributes, error?: unknown): void;
}

/**
 * Runs `operation` as a named, timed unit of work: one span (when tracing is on) and one log record (an
 * `OperationRecord`). Whatever `operation` resolves to is returned, and whatever it throws is rethrown unchanged.
 */
export type Measure = <T>(name: string, operation: () => Promise<T>, attributes?: Attributes) => Promise<T>;

export interface Telemetry {
	logger: Logger;
	measure: Measure;
	/** Flushes and stops exporting. Call once, when the process shuts down. */
	shutdown(): Promise<void>;
}

/** How a measured operation ended. An aborted operation (the caller cancelled it) is not an error. */
export type OperationResult = "SUCCESS" | "ERROR" | "CANCELLED";

/** An error as it is written to the logs. */
export type SerializedError = {
	type: string;
	message: string;
	code?: string;
	stack?: string;
	cause?: SerializedError;
};

/** The fields every measured operation writes to its log record, alongside the attributes passed in. */
export type OperationRecord = {
	action_name: string;
	result: OperationResult;
	duration_ms: number;
	error?: SerializedError;
};
