import { ContextCompression, ContextUsage } from "./AgentRun";
import { Message } from "./Message";

/**
 * POST /agent/run/stream takes the same body as POST /agent/run (AgentRunRequest).
 *
 * If the run fails before anything has been streamed, the endpoint answers like /agent/run: a non-2xx status with an
 * AgentErrorResponse JSON body. Otherwise it answers 200 with `Content-Type: application/x-ndjson`: one
 * AgentRunStreamEvent per line, ending with exactly one `done` or `error` event.
 */
type AgentRunStreamEvent =
	/** More text of the assistant's answer. Append it to the text received so far. */
	| { type: "delta"; content: string }
	/**
	 * The text streamed since the last tool call (or the start) was not the answer after all (the model went on to
	 * call a tool). Throw it away.
	 */
	| { type: "discard" }
	/** The model called a tool. */
	| { type: "tool_call"; name: string }
	/** A tool finished. `ok` is false if it failed (the failure is passed to the model, the run goes on). */
	| { type: "tool_result"; name: string; ok: boolean }
	/** The agent is searching the web for these queries before answering. */
	| { type: "web_search"; queries: string[] }
	/**
	 * The web search finished. `sources` are the pages whose passages were handed to the model; `ok` is false if it
	 * failed or found nothing useful (the run goes on without results).
	 */
	| { type: "web_search_result"; ok: boolean; sources: { title: string; url: string }[] }
	/**
	 * The conversation is too long for the model's context window: the agent is summarising the earlier messages
	 * ("started"), has done so ("finished", the `done` event then carries `compression`), or could not, and goes on
	 * with the whole conversation ("failed").
	 */
	| { type: "context_compression"; phase: "started" | "finished" | "failed" }
	/** The run finished. `response` is the final answer and is authoritative over the deltas. */
	| {
			type: "done";
			response: string;
			messages: Message[];
			compression?: ContextCompression;
			contextUsage?: ContextUsage;
	  }
	/** The run failed after streaming had started. `statusCode` is what /agent/run would have answered with. */
	| { type: "error"; statusCode: number; error: string; details?: unknown };

/** Every event except the terminal `done` and `error`. */
type AgentRunProgressEvent = Exclude<AgentRunStreamEvent, { type: "done" } | { type: "error" }>;

export { type AgentRunStreamEvent, type AgentRunProgressEvent };
