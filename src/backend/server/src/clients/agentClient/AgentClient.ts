import type {
	AgentGenerateRequest,
	AgentGenerateResponse,
	AgentModelsResponse,
	AgentRunRequest,
	AgentRunResponse,
	AgentTitleRequest,
	AgentTitleResponse,
} from "@AgentContracts";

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

	private request = async <T extends AgentResponse>(
		method: "GET" | "POST",
		path: string,
		body?: unknown,
	): Promise<AgentCallResult<T>> => {
		let response: Response;
		try {
			response = await fetch(new URL(path, this.baseUrl).toString(), {
				method,
				headers: {
					"X-Agent-Token": this.token,
					...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				},
				body: body !== undefined ? JSON.stringify(body) : undefined,
			});
		} catch (error) {
			return {
				ok: false,
				status: 502,
				error: `Agent server is unavailable: ${String((error as Error)?.message ?? error)}`,
			};
		}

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

	title = (request: AgentTitleRequest) => this.request<AgentTitleResponse>("POST", "/agent/title", request);

	generate = (request: AgentGenerateRequest) =>
		this.request<AgentGenerateResponse>("POST", "/agent/generate", request);

	listModels = () => this.request<AgentModelsResponse>("GET", "/agent/models");
}

export type { AgentCallResult };
