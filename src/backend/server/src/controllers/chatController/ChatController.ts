import { randomUUID } from "node:crypto";
import { Express, Request, Response } from "express";
import type { AgentRunProgressEvent } from "@AgentContracts";
import { BaseController } from "@Shared/controllers/BaseController";
import { logger } from "@Shared/logging";
import { getUserChatHistoryById, saveUserChatHistory } from "@Shared/clients/mongoClient/chatHistory";
import { verifyToken } from "@Shared/middleware/verifyToken";
import { AgentClient } from "../../clients/agentClient";
import { getMcpServers } from "../../config/mcpServers";
import { validateChatPostBody } from "./validateChatPostBody";

const FALLBACK_CHAT_NAME = "New chat";
const IS_DEV = process.env.NODE_ENV === "dev";

/** How the agent's answer is delivered: all at once as JSON, or streamed as server-sent events. */
type ChatMode = "whole" | "stream";

/**
 * Starts a server-sent events response on first use. Until then nothing has been sent, so errors can still be
 * reported with a proper HTTP status.
 */
const createEventStream = (res: Response) => ({
	get started() {
		return res.headersSent;
	},
	send(event: string, data: unknown) {
		if (res.destroyed) {
			return;
		}
		if (!res.headersSent) {
			res.status(200);
			res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
			res.setHeader("Cache-Control", "no-cache, no-transform");
			// Stop NGINX from buffering the stream.
			res.setHeader("X-Accel-Buffering", "no");
			res.flushHeaders();
		}
		res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
	},
});

export class ChatController extends BaseController {
	private readonly agentClient: AgentClient;

	constructor(baseUrl: string, agentClient: AgentClient) {
		super(baseUrl);
		this.agentClient = agentClient;
	}

	setupRoutes = (app: Express) => {
		app.post(this.baseUrl, verifyToken, (req, res) => this.handleChat(req, res, "whole"));
		app.post(`${this.baseUrl}/stream`, verifyToken, (req, res) => this.handleChat(req, res, "stream"));
	};

	private handleChat = async (req: Request, res: Response, mode: ChatMode) => {
		// Streaming clients cancel by disconnecting. A cancelled request stops the agent (and so the model) and saves
		// nothing. Listen from the start so a cancel during the steps before the run is caught too.
		const abortController = new AbortController();
		if (mode === "stream") {
			res.on("close", () => {
				if (!res.writableFinished) {
					abortController.abort();
				}
			});
		}
		const isCancelled = () => abortController.signal.aborted;

		const validationResult = validateChatPostBody(req.body);
		if (validationResult.ok === false) {
			return res.status(400).json({
				ok: false,
				error: validationResult.error,
			});
		}

		const { prompt, chatId, model } = validationResult.value;
		const authenticatedUserId = this.getAuthenticatedUserId(req, res);
		if (!authenticatedUserId || !authenticatedUserId.trim()) {
			return res.status(403).json({
				ok: false,
				error: "Authenticated user id missing from token.",
			});
		}

		const availableModels = await logger("Agent list models", () => this.agentClient.listModels());
		if (availableModels.ok === false) {
			return res.status(availableModels.status).json({
				ok: false,
				error: availableModels.error,
			});
		}

		if (!availableModels.data.models.includes(model)) {
			return res.status(400).json({
				ok: false,
				error: "Error, selected model is not available.",
				model,
				availableModels: availableModels.data.models,
			});
		}

		const activeChatHistory = await getUserChatHistoryById(this.mongoClient, authenticatedUserId, chatId);

		// Name new chats concurrently with the agent run. The client never rejects, so this cannot go unhandled.
		const chatNamePromise = activeChatHistory
			? undefined
			: logger("Agent generate chat name", () => this.agentClient.title({ model, prompt }));

		const runRequest = {
			model,
			messages: [...(activeChatHistory?.messages ?? []), { role: "user" as const, content: prompt }],
			mcpServers: getMcpServers(),
		};

		if (isCancelled()) {
			return undefined;
		}

		const events = createEventStream(res);
		const run = await logger("Agent run", () =>
			mode === "stream"
				? this.agentClient.runStream(runRequest, {
						onEvent: (event: AgentRunProgressEvent) => events.send(event.type, event),
						signal: abortController.signal,
					})
				: this.agentClient.run(runRequest),
		);

		if (isCancelled()) {
			return undefined;
		}

		if (run.ok === false) {
			if (events.started) {
				events.send("error", { ok: false, error: run.error });
				return res.end();
			}
			return res.status(run.status).json({
				ok: false,
				error: run.error,
			});
		}

		let chatName = activeChatHistory?.name;
		if (chatName === undefined) {
			const title = await chatNamePromise;
			chatName = title?.ok ? title.data.title : FALLBACK_CHAT_NAME;
		}

		// The run may have finished just as the client cancelled (e.g. while the title was still being generated).
		if (isCancelled()) {
			return undefined;
		}

		const chatHistory = {
			id: activeChatHistory?.id ?? randomUUID(),
			name: chatName,
			messages: run.data.messages,
		};

		await saveUserChatHistory(this.mongoClient, authenticatedUserId, chatHistory);

		const result = {
			ok: true,
			response: run.data.response,
			chatId: chatHistory.id,
			name: chatName,
			// For debugging only. Allowlist dev so any other/unset NODE_ENV (prod, staging) never exposes it.
			...(IS_DEV ? { chatHistory } : {}),
		};

		if (mode === "stream") {
			events.send("done", result);
			return res.end();
		}
		return res.json(result);
	};
}
