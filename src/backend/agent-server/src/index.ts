import express from "express";
import * as dotenv from "dotenv";
import { AgentController, HealthController } from "./controllers";
import { getConfig } from "./config";
import { OllamaClient } from "./ollama";

dotenv.config();

const config = getConfig();

const app = express();
// Chat histories (including tool output) can be large.
app.use(express.json({ limit: "10mb" }));

const ollama = new OllamaClient(config.ollamaBaseUrl);

[new HealthController("/"), new AgentController("/agent", { ollama })].forEach((controller) =>
	controller.setupRoutes(app),
);

const httpServer = app.listen(config.port, () => {
	console.log(`agent-server listening on port ${config.port}`);
});

const shutdown = (signal: NodeJS.Signals) => {
	console.log(`Received ${signal}. Shutting down agent-server...`);
	httpServer.close(() => process.exit(0));
	setTimeout(() => process.exit(1), 10000).unref();
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
