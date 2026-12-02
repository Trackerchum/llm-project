/** A failure that should be reported to the caller with a specific HTTP status. */
export class AgentError extends Error {
	readonly statusCode: number;
	readonly details?: unknown;

	constructor(statusCode: number, message: string, details?: unknown) {
		super(message);
		this.name = "AgentError";
		this.statusCode = statusCode;
		this.details = details;
	}
}
