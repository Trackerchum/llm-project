import { createRequestId } from "../helpers/createRequestId";
import { JsonRpcResponse, JsonRpcRequest } from "../types/mcp";
import { Client } from "./Client";

export class MCPClient {
	private client: Client;
	private sessionId: string | null = null;

	constructor() {
		this.client = new Client("/api/mcp");
	}

	private getSessionIdFromHeaders(headers: Headers): string | null {
		return headers.get("mcp-session-id");
	}

	private setSessionHeader(sessionId: string | null) {
		if (!sessionId) {
			return;
		}

		this.sessionId = sessionId;

		// Use canonical header to avoid duplicate case-variants being merged.
		this.client.defaultHeaders = {
			...this.client.defaultHeaders,
			"mcp-session-id": sessionId,
		};
	}

	getSessionId(): string | null {
		return this.sessionId;
	}

	private clearSessionHeader() {
		this.sessionId = null;

		const headers = new Headers(this.client.defaultHeaders);
		headers.delete("mcp-session-id");
		this.client.defaultHeaders = headers;
	}

	private formatErrorMessage(error: unknown): string {
		if (error instanceof Error) {
			return error.message;
		}

		if (typeof error === "string") {
			return error;
		}

		if (error && typeof error === "object") {
			const candidate = error as { message?: unknown; error?: unknown };

			if (typeof candidate.message === "string") {
				return candidate.message;
			}

			if (candidate.error && typeof candidate.error === "object") {
				const nested = candidate.error as { message?: unknown };
				if (typeof nested.message === "string") {
					return nested.message;
				}
			}

			try {
				return JSON.stringify(error);
			} catch {
				return "Unknown error object";
			}
		}

		return String(error);
	}

	private isJsonRpcErrorLike(error: unknown): error is {
		jsonrpc: "2.0";
		id: string | number | null;
		error: { code: number; message: string; data?: unknown };
	} {
		if (!error || typeof error !== "object") {
			return false;
		}

		// dry-ignore: the agent server's MCP client checks JSON-RPC replies the same way; frontend and backend share no code.
		const candidate = error as {
			jsonrpc?: unknown;
			id?: unknown;
			error?: { code?: unknown; message?: unknown; data?: unknown };
		};

		return (
			candidate.jsonrpc === "2.0" &&
			candidate.error !== undefined &&
			typeof candidate.error === "object" &&
			typeof candidate.error.code === "number" &&
			typeof candidate.error.message === "string"
		);
	}

	async request<TResult, TParams = Record<string, unknown>>(
		method: string,
		params?: TParams,
	): Promise<JsonRpcResponse<TResult>> {
		// dry-ignore: the agent server's MCP client builds requests the same way; frontend and backend share no code.
		const payload: JsonRpcRequest<TParams> = {
			jsonrpc: "2.0",
			id: createRequestId(),
			method,
			...(params !== undefined ? { params } : {}),
		};

		const response = await this.client.post<JsonRpcResponse<TResult>>("", payload);

		this.setSessionHeader(this.getSessionIdFromHeaders(response.headers));

		if (response.isError) {
			if (this.isJsonRpcErrorLike(response.error)) {
				return response.error as JsonRpcResponse<TResult>;
			}

			return {
				jsonrpc: "2.0",
				id: payload.id,
				error: {
					code: -32000,
					message: this.formatErrorMessage(response.error),
					...(response.error && typeof response.error === "object" ? { data: response.error } : {}),
				},
			};
		}

		return response.data;
	}

	async initialize(params: Record<string, unknown>) {
		// A fresh initialize must not include an old session id.
		this.clearSessionHeader();

		const response = await this.request("initialize", params);

		if (!("error" in response)) {
			if (!this.sessionId) {
				return {
					jsonrpc: "2.0",
					id: response.id,
					error: {
						code: -32000,
						message: "Initialize succeeded but no MCP session id was returned by the server.",
					},
				};
			}

			await this.client.post("", {
				jsonrpc: "2.0",
				method: "notifications/initialized",
				params: {},
			});
		}

		return response;
	}

	toolsList(params: Record<string, unknown> = {}) {
		return this.request("tools/list", params);
	}

	callTool(params: { name: string; arguments?: Record<string, unknown> }) {
		return this.request("tools/call", params);
	}
}
