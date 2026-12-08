// First: sets up telemetry (and loads .env) before anything that serves or makes HTTP requests is loaded.
import "./instrumentation";
import express from "express";
import { AgentController, HealthController } from "./controllers";
import { canReadImages, contextWindow } from "./harness";
import { getConfig } from "./config";
import { requireAgentToken } from "./middleware/requireAgentToken";
import { OllamaClient } from "./ollama";
import { createWebRetrieverFromConfig } from "./rag/createWebRetrieverFromConfig";
import { getTelemetry, log } from "./telemetry";

const config = getConfig();

const app = express();
// Chat histories (including tool output and every image attached to the chat) can be large.
app.use(express.json({ limit: "50mb" }));

const ollama = new OllamaClient(config.ollamaBaseUrl);
const webRetriever = createWebRetrieverFromConfig(config, ollama);

// Health stays open (for container checks); everything under /agent needs the shared secret.
app.use("/agent", requireAgentToken(config.authToken));

[
	new HealthController("/"),
	new AgentController("/agent", {
		ollama,
		mcpAllowedHosts: config.mcpAllowedHosts,
		webRetriever,
		modelOptions: config.ollamaNumCtx ? { num_ctx: config.ollamaNumCtx } : undefined,
		canReadImages: (model) => canReadImages(ollama, model),
		contextWindow: (model) => contextWindow(ollama, model, config.ollamaNumCtx),
	}),
].forEach((controller) => controller.setupRoutes(app));

const httpServer = app.listen(config.port, () => {
	log.info("Listening", { port: config.port });
});

const shutdown = (signal: NodeJS.Signals) => {
	log.info("Shutting down", { signal });
	httpServer.close(() => {
		// Send any spans still buffered before exiting.
		void (getTelemetry().shutdown?.() ?? Promise.resolve()).finally(() => process.exit(0));
	});
	setTimeout(() => process.exit(1), 10000).unref();
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
