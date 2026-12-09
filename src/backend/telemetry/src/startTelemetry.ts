import { trace } from "@opentelemetry/api";
import { createLogger, LoggerLevel } from "./createLogger";
import { createMeasure } from "./createMeasure";
import { isTracingConfigured, startTracing, TracingOptions } from "./tracing";
import { Logger, Measure, Telemetry } from "./types";

export type TelemetryOptions = {
	/** The service's name in logs and traces. `OTEL_SERVICE_NAME` overrides it. */
	serviceName: string;
	serviceVersion?: string;
	/** Read for `LOG_LEVEL`, `NODE_ENV` and the standard `OTEL_*` variables. Defaults to `process.env`. */
	env?: NodeJS.ProcessEnv;
	/** Passed to the tracing setup. */
	tracing?: Pick<TracingOptions, "exporter" | "traceRequestsTo">;
};

const LEVELS: LoggerLevel[] = ["debug", "info", "warn", "error", "silent"];

/** `LOG_LEVEL` if it names a level; otherwise "info", or "silent" in tests (Vitest sets `NODE_ENV=test`) so test output stays readable. */
const logLevelFrom = (env: NodeJS.ProcessEnv): LoggerLevel => {
	const level = env.LOG_LEVEL?.toLowerCase() as LoggerLevel | undefined;
	if (level && LEVELS.includes(level)) {
		return level;
	}
	return env.NODE_ENV === "test" ? "silent" : "info";
};

/**
 * Logging and tracing for one service. Tracing starts only if an OTLP endpoint is configured
 * (`OTEL_EXPORTER_OTLP_ENDPOINT` or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`) or an exporter is passed; without one,
 * `measure` still writes its log records.
 */
export const createTelemetry = ({
	serviceName,
	serviceVersion,
	env = process.env,
	tracing: tracingOptions,
}: TelemetryOptions): Telemetry => {
	const name = env.OTEL_SERVICE_NAME || serviceName;
	const tracing =
		tracingOptions?.exporter || isTracingConfigured(env)
			? startTracing({ serviceName: name, serviceVersion, ...tracingOptions })
			: undefined;
	const logger = createLogger({ serviceName: name, level: logLevelFrom(env) });

	if (tracing && !tracingOptions?.exporter) {
		logger.info("Exporting traces", {
			otlp_endpoint: env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || env.OTEL_EXPORTER_OTLP_ENDPOINT,
		});
	}

	return {
		logger,
		measure: createMeasure(logger, trace.getTracer(name, serviceVersion)),
		shutdown: async () => {
			await tracing?.shutdown();
		},
	};
};

let current: Telemetry | undefined;

/**
 * The process-wide instance that `log` and `measure` use. Until `startTelemetry` runs it is a logger without
 * tracing, so code that logs works the same in tests and scripts.
 */
export const getTelemetry = (): Telemetry => {
	current ??= createTelemetry({ serviceName: "unknown-service", env: { ...process.env, OTEL_SDK_DISABLED: "true" } });
	return current;
};

/**
 * Sets up logging and tracing for this process and makes it the instance `log` and `measure` use. Call it once, as
 * early as possible: before Express or any HTTP client is loaded.
 */
export const startTelemetry = (options: TelemetryOptions): Telemetry => {
	current = createTelemetry(options);
	return current;
};

/** Logs through the process-wide instance. */
export const log: Logger = {
	debug: (message, attributes) => getTelemetry().logger.debug(message, attributes),
	info: (message, attributes) => getTelemetry().logger.info(message, attributes),
	warn: (message, attributes, error) => getTelemetry().logger.warn(message, attributes, error),
	error: (message, attributes, error) => getTelemetry().logger.error(message, attributes, error),
};

/** Measures through the process-wide instance. */
export const measure: Measure = (name, operation, attributes) => getTelemetry().measure(name, operation, attributes);
