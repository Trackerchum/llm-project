import { createHash, timingSafeEqual } from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { AgentErrorResponse } from "../contracts";

const AGENT_TOKEN_HEADER = "x-agent-token";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * Rejects requests that do not carry the shared secret in the X-Agent-Token header.
 * Defence in depth on top of network isolation: the agent runs LLM calls and opens connections to MCP servers for
 * whoever can call it, so only the server it is paired with should be able to.
 */
const requireAgentToken = (expectedToken: string) => {
	const expectedDigest = digest(expectedToken);

	return (req: Request, res: Response, next: NextFunction) => {
		const header = req.headers[AGENT_TOKEN_HEADER];
		const provided = Array.isArray(header) ? header[0] : header;

		// Compare fixed-length digests so the comparison time does not depend on how much of the token matched.
		if (typeof provided !== "string" || !timingSafeEqual(digest(provided), expectedDigest)) {
			const body: AgentErrorResponse = { ok: false, error: "Unauthorized." };
			return res.status(401).json(body);
		}

		return next();
	};
};

export { requireAgentToken, AGENT_TOKEN_HEADER };
