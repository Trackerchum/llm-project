import type {
	AgentGenerateRequest,
	AgentGenerateResponse,
	AgentModelsResponse,
	AgentRunProgressEvent,
	AgentRunRequest,
	AgentRunResponse,
	AgentRunStreamEvent,
	AgentTitleRequest,
	AgentTitleResponse,
} from "@AgentContracts";
import { readNdjson } from "./readNdjson";

type AgentResponse = { ok: true } | { ok: false; error: string; details?: unknown };

/** Result of calling the agent-server. Never throws: network and HTTP failures are reported as `ok: false`. */
type AgentCallResult<T extends AgentResponse> =
	| { ok: true; data: Extract<T, { ok: true }> }
	| { ok: false; status: number; error: string; details?: unknown };

export class AgentClient {
	private readonly baseUrl: string;
	private readonly token: string;

	/**
	 * @param baseUrl internal URL of the agent-server
	 * @param token shared secret the agent-server requires in X-Agent-Token
	 */
	constructor(baseUrl: string, token: string) {
		this.baseUrl = baseUrl;
		this.token = token;
	}

	private send = async (
		method: "GET" | "POST",
		path: string,
		body?: unknown,
		signal?: AbortSignal,
	): Promise<{ ok: true; response: Response } | { ok: false; status: number; error: string }> => {
		try {
			const response = await fetch(new URL(path, this.baseUrl).toString(), {
				method,
				headers: {
					"X-Agent-Token": this.token,
					...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				},
				body: body !== undefined ? JSON.stringify(body) : undefined,
				signal,
			});
			return { ok: true, response };
		} catch (error) {
			return {
				ok: false,
				status: 502,
				error: `Agent server is unavailable: ${String((error as Error)?.message ?? error)}`,
			};
		}
	};

	private request = async <T extends AgentResponse>(
		method: "GET" | "POST",
		path: string,
		body?: unknown,
	): Promise<AgentCallResult<T>> => {
		const sent = await this.send(method, path, body);
		if (sent.ok === false) {
			return sent;
		}
		return this.readJson<T>(sent.response);
	};

	private readJson = async <T extends AgentResponse>(response: Response): Promise<AgentCallResult<T>> => {
		let payload: unknown;
		try {
			payload = await response.json();
		} catch {
			return {
				ok: false,
				status: 502,
				error: `Agent server returned an unreadable response (HTTP ${response.status}).`,
			};
		}

		const parsed = payload as Partial<AgentResponse> | null;
		if (response.ok && parsed && parsed.ok === true) {
			return { ok: true, data: payload as Extract<T, { ok: true }> };
		}

		const failure = parsed && parsed.ok === false ? parsed : undefined;
		return {
			ok: false,
			status: response.ok ? 502 : response.status,
			error: failure?.error ?? `Agent server returned an unexpected response (HTTP ${response.status}).`,
			details: failure?.details,
		};
	};

	run = (request: AgentRunRequest) => this.request<AgentRunResponse>("POST", "/agent/run", request);

	/**
	 * Like `run`, but streams the run's progress to `onEvent` while it goes. Resolves like `run` once the run
	 * finishes; `onEvent` never sees the terminal `done`/`error` events, they become the result.
	 */
	runStream = async (
		request: AgentRunRequest,
		options: { onEvent: (event: AgentRunProgressEvent) => void; signal?: AbortSignal },
	): Promise<AgentCallResult<AgentRunResponse>> => {
		const sent = await this.send("POST", "/agent/run/stream", request, options.signal);
		if (sent.ok === false) {
			return sent;
		}

		const { response } = sent;
		const contentType = response.headers.get("content-type") ?? "";
		if (!response.ok || !response.body || !contentType.includes("application/x-ndjson")) {
			// Failed before streaming started: a plain JSON response, as from /agent/run.
			return this.readJson<AgentRunResponse>(response);
		}

		let result: AgentCallResult<AgentRunResponse> | undefined;
		try {
			await readNdjson(response.body, (value) => {
				const event = value as AgentRunStreamEvent;
				if (event.type === "done") {
					const { response, messages, compression } = event;
					result = {
						ok: true,
						data: { ok: true, response, messages, ...(compression ? { compression } : {}) },
					};
				} else if (event.type === "error") {
					result = { ok: false, status: event.statusCode, error: event.error, details: event.details };
				} else if (result === undefined) {
					options.onEvent(event);
				}
			});
		} catch (error) {
			return {
				ok: false,
				status: 502,
				error: `Agent server stream failed: ${String((error as Error)?.message ?? error)}`,
			};
		}

		return (
			result ?? {
				ok: false,
				status: 502,
				error: "Agent server stream ended without a result.",
			}
		);
	};

	title = (request: AgentTitleRequest) => this.request<AgentTitleResponse>("POST", "/agent/title", request);

	generate = (request: AgentGenerateRequest) =>
		this.request<AgentGenerateResponse>("POST", "/agent/generate", request);

	listModels = () => this.request<AgentModelsResponse>("GET", "/agent/models");
}

export type { AgentCallResult };
