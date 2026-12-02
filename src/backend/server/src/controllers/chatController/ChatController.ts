import { randomUUID } from "node:crypto";
import { Express } from "express";
import { BaseController } from "@Shared/controllers/BaseController";
import { logger } from "@Shared/logging";
import { getUserChatHistoryById, saveUserChatHistory } from "@Shared/clients/mongoClient/chatHistory";
import { verifyToken } from "@Shared/middleware/verifyToken";
import { AgentClient } from "../../clients/agentClient";
import { getMcpServers } from "../../config/mcpServers";
import { validateChatPostBody } from "./validateChatPostBody";

const FALLBACK_CHAT_NAME = "New chat";
const IS_DEV = process.env.NODE_ENV === "dev";

export class ChatController extends BaseController {
	private readonly agentClient: AgentClient;

	constructor(baseUrl: string, agentClient: AgentClient) {
		super(baseUrl);
		this.agentClient = agentClient;
	}

	setupRoutes = (app: Express) => {
		app.post(this.baseUrl, verifyToken, async (req, res) => {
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

			const run = await logger("Agent run", () =>
				this.agentClient.run({
					model,
					messages: [...(activeChatHistory?.messages ?? []), { role: "user", content: prompt }],
					mcpServers: getMcpServers(),
				}),
			);

			if (run.ok === false) {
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

			const chatHistory = {
				id: activeChatHistory?.id ?? randomUUID(),
				name: chatName,
				messages: run.data.messages,
			};

			await saveUserChatHistory(this.mongoClient, authenticatedUserId, chatHistory);

			return res.json({
				ok: true,
				response: run.data.response,
				chatId: chatHistory.id,
				name: chatName,
				// For debugging only. Allowlist dev so any other/unset NODE_ENV (prod, staging) never exposes it.
				...(IS_DEV ? { chatHistory } : {}),
			});
		});
	};
}
