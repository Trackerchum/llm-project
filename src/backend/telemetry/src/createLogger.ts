import { context, isSpanContextValid, trace } from "@opentelemetry/api";
import pino, { DestinationStream } from "pino";
import { serializeError } from "./serializeError";
import { Attributes, Logger, LogLevel } from "./types";

export type LoggerLevel = LogLevel | "silent";

export type LoggerOptions = {
	/** Written as `service` on every record. */
	serviceName: string;
	/** The lowest level written. Defaults to "info". */
	level?: LoggerLevel;
	/** Where records go. Defaults to stdout. */
	destination?: DestinationStream;
};

/** The ids of the active span, so a log line can be found from its trace and the other way round. */
const activeTraceIds = () => {
	const spanContext = trace.getSpan(context.active())?.spanContext();
	return spanContext && isSpanContextValid(spanContext)
		? { trace_id: spanContext.traceId, span_id: spanContext.spanId }
		: {};
};

/**
 * A logger that writes one JSON object per line:
 * `{ level, time, service, trace_id?, span_id?, msg, ...attributes, error? }`.
 */
export const createLogger = ({ serviceName, level = "info", destination }: LoggerOptions): Logger => {
	const options: pino.LoggerOptions = {
		level,
		base: { service: serviceName },
		messageKey: "msg",
		timestamp: pino.stdTimeFunctions.isoTime,
		formatters: { level: (label) => ({ level: label }) },
		mixin: activeTraceIds,
		serializers: { error: serializeError },
	};
	const log = destination ? pino(options, destination) : pino(options);

	const fields = (attributes?: Attributes, error?: unknown) =>
		error === undefined ? { ...attributes } : { ...attributes, error };

	return {
		debug: (message, attributes) => log.debug(fields(attributes), message),
		info: (message, attributes) => log.info(fields(attributes), message),
		warn: (message, attributes, error) => log.warn(fields(attributes, error), message),
		error: (message, attributes, error) => log.error(fields(attributes, error), message),
	};
};
