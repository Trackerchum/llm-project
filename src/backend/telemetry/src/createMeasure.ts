import { Attributes as SpanAttributes, SpanStatusCode, Tracer } from "@opentelemetry/api";
import { performance } from "node:perf_hooks";
import { isAbortError, serializeError } from "./serializeError";
import { Attributes, Logger, Measure, OperationResult } from "./types";

const definedAttributes = (attributes?: Attributes): SpanAttributes =>
	Object.fromEntries(Object.entries(attributes ?? {}).filter(([, value]) => value !== undefined)) as SpanAttributes;

const elapsedMs = (start: number) => Math.round((performance.now() - start) * 10) / 10;

/**
 * Measures operations as spans of `tracer` and as log records of `logger`. With no tracer provider registered the
 * spans are no-ops, so this works the same whether or not tracing is on.
 */
export const createMeasure =
	(logger: Logger, tracer: Tracer): Measure =>
	(name, operation, attributes) =>
		tracer.startActiveSpan(name, { attributes: definedAttributes(attributes) }, async (span) => {
			const start = performance.now();
			const record = (result: OperationResult): Attributes => ({
				...attributes,
				action_name: name,
				result,
				duration_ms: elapsedMs(start),
			});

			try {
				const value = await operation();
				logger.info(name, record("SUCCESS"));
				return value;
			} catch (error) {
				if (isAbortError(error)) {
					span.setAttribute("operation.cancelled", true);
					logger.info(name, record("CANCELLED"));
				} else {
					const { type, message } = serializeError(error);
					span.recordException({ name: type, message, stack: (error as Error)?.stack });
					span.setStatus({ code: SpanStatusCode.ERROR, message });
					logger.error(name, record("ERROR"), error);
				}
				throw error;
			} finally {
				span.end();
			}
		});
