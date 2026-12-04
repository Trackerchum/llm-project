import { Express } from "express";
import { BaseController } from "@Shared/controllers/BaseController";
import { measure } from "@Shared/logging";
import { claimAnonymousChats, createChatHistoryStore, getChatOwner, identifyChatOwner } from "../../chatOwner";

export class ChatHistoryController extends BaseController {
	setupRoutes = (app: Express) => {
		app.get(`${this.baseUrl}/histories`, identifyChatOwner, claimAnonymousChats(this), async (_req, res) => {
			const owner = getChatOwner(res);
			const chatHistoryStore = createChatHistoryStore(owner, this);

			try {
				const chatHistories = await measure("getChatHistories", () => chatHistoryStore.list(), {
					owner: owner.kind,
				});
				return res.json({
					ok: true,
					anonymous: owner.kind === "anonymous",
					...(owner.kind === "user" ? { userId: owner.userId } : {}),
					chatHistories,
				});
			} catch (error) {
				return res.status(500).json({
					ok: false,
					error: `Error fetching chat histories: ${error}`,
				});
			}
		});

		app.delete(`${this.baseUrl}/:chatId`, identifyChatOwner, claimAnonymousChats(this), async (req, res) => {
			const owner = getChatOwner(res);
			const chatHistoryStore = createChatHistoryStore(owner, this);

			const chatId = `${req.params.chatId ?? ""}`.trim();
			if (!chatId) {
				return res.status(400).json({
					ok: false,
					error: "Chat id is required.",
				});
			}

			try {
				await measure("deleteChatHistory", () => chatHistoryStore.delete(chatId), { owner: owner.kind });
				return res.json({ ok: true, chatId });
			} catch (error) {
				return res.status(500).json({
					ok: false,
					error: `Error deleting chat history: ${error}`,
				});
			}
		});
	};
}
