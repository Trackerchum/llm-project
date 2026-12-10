import { context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { CompositePropagator, W3CBaggagePropagator, W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { MongoDBInstrumentation } from "@opentelemetry/instrumentation-mongodb";
import { RedisInstrumentation } from "@opentelemetry/instrumentation-redis";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor, SimpleSpanProcessor, SpanExporter, TracerProvider } from "@opentelemetry/sdk-trace";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";

export type TracingOptions = {
	serviceName: string;
	serviceVersion?: string;
	/**
	 * Where spans go. Defaults to OTLP over HTTP, configured by the standard `OTEL_EXPORTER_OTLP_*` variables and
	 * batched. Any other exporter gets each span as soon as it ends.
	 */
	exporter?: SpanExporter;
	/**
	 * Whether outgoing requests to `hostname` get a span and a `traceparent` header. Defaults to `isInternalHost`, so
	 * pages and search engines on the internet are not sent trace ids.
	 */
	traceRequestsTo?: (hostname: string) => boolean;
};

export type Tracing = { shutdown: () => Promise<void> };

/**
 * Services on the Docker networks (single-label names such as `llm-ollama`) and the loopback interface. Calls to
 * anything else are still covered by the caller's own spans, but carry no trace context.
 */
export const isInternalHost = (hostname: string): boolean => {
	const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
	return host === "localhost" || host === "127.0.0.1" || host === "::1" || /^[a-z0-9-]+$/.test(host);
};

const hostnameOf = (origin: string): string => {
	try {
		return new URL(origin).hostname;
	} catch {
		return "";
	}
};

/** Whether the environment asks for traces to be exported. */
export const isTracingConfigured = (env: NodeJS.ProcessEnv): boolean =>
	env.OTEL_SDK_DISABLED?.toLowerCase() !== "true" &&
	env.OTEL_TRACES_EXPORTER?.toLowerCase() !== "none" &&
	Boolean(env.OTEL_EXPORTER_OTLP_ENDPOINT || env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT);

/**
 * Registers a global tracer provider, W3C trace-context propagation and the instrumentations: HTTP and fetch, Express
 * (which names each request span after its route), MongoDB and Redis. Call it before the code that serves or makes
 * HTTP requests is loaded.
 *
 * The Express, MongoDB and Redis instrumentations patch those packages as Node loads them from node_modules, so a
 * service's bundle must leave them out: see `instrumentedPackages`.
 */
export const startTracing = ({
	serviceName,
	serviceVersion,
	exporter,
	traceRequestsTo = isInternalHost,
}: TracingOptions): Tracing => {
	const provider = new TracerProvider({
		resource: resourceFromAttributes({
			[ATTR_SERVICE_NAME]: serviceName,
			...(serviceVersion ? { [ATTR_SERVICE_VERSION]: serviceVersion } : {}),
		}),
		spanProcessors: [
			exporter
				? new SimpleSpanProcessor({ exporter })
				: new BatchSpanProcessor({ exporter: new OTLPTraceExporter() }),
		],
	});
	// Spans need a context manager to find their parent within this process, and a propagator to carry the trace to
	// other services in the W3C `traceparent` and `baggage` headers.
	context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
	propagation.setGlobalPropagator(
		new CompositePropagator({ propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()] }),
	);
	trace.setGlobalTracerProvider(provider);

	const unregister = registerInstrumentations({
		tracerProvider: provider,
		instrumentations: [
			new HttpInstrumentation({
				ignoreIncomingRequestHook: (request) => request.url === "/health",
				ignoreOutgoingRequestHook: (request) =>
					!traceRequestsTo(String(request.hostname ?? request.host ?? "").replace(/:\d+$/, "")),
			}),
			new UndiciInstrumentation({
				ignoreRequestHook: (request) => !traceRequestsTo(hostnameOf(request.origin)),
			}),
			// Spans for each middleware and route handler, and the matched route (`GET /chat/:id`) as the request
			// span's name and `http.route`.
			new ExpressInstrumentation(),
			// Statements are recorded with their values replaced by `?`.
			new MongoDBInstrumentation(),
			// Keys hold emails and session ids, so only the command name is recorded. Commands outside a trace, such
			// as the client's own reconnects, get no span.
			new RedisInstrumentation({ dbStatementSerializer: (command) => command, requireParentSpan: true }),
		],
	});

	return {
		shutdown: async () => {
			unregister();
			await provider.shutdown();
			trace.disable();
			propagation.disable();
			context.disable();
		},
	};
};
