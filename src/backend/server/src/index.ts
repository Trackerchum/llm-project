// First: sets up telemetry (and loads .env) before anything that serves or makes HTTP requests is loaded.
import "./instrumentation";
import express from "express";
import { getDIClasses, setupControllers, setupGracefulShutdown } from "@Shared/controllers";
import { log } from "@Shared/logging";
import { AgentClient } from "./clients/agentClient";
import { ChatController, ChatHistoryController, GenerateController, HomeController } from "./controllers";
import { parseJsonBody } from "./requestBody";

const app = express();
// Requests arrive through the NGINX proxy on a private Docker network. Trust its X-Forwarded-* headers so req.ip and
// req.secure describe the client, not the proxy.
app.set("trust proxy", "loopback, linklocal, uniquelocal");
// Chat messages can carry images, so bodies may be large. One too large, or not JSON, gets a readable JSON error.
app.use(parseJsonBody());

const port = parseInt(process.env.API_PORT, 10);

const diClasses = getDIClasses({
	redis: {
		hostname: process.env.REDIS_HOSTNAME,
		port: parseInt(process.env.REDIS_PORT, 10),
		password: process.env.REDIS_PASSWORD,
	},
	mongo: {
		url: process.env.MONGO_URL,
	},
});

const agentClient = new AgentClient(process.env.AGENT_BASE_URL, process.env.AGENT_TOKEN);

Promise.all([diClasses.redisClient.connect(), diClasses.mongoClient.connect()])
	.then(() => {
		setupControllers(
			app,
			[
				new HomeController("/"),
				new ChatController("/chat", agentClient),
				new ChatHistoryController("/chatHistory"),
				new GenerateController("/generate", agentClient),
			],
			diClasses,
		);

		const httpServer = app.listen(port, () => {
			log.info("Listening", { port });
		});
		setupGracefulShutdown(httpServer, diClasses);
	})
	.catch((error) => {
		log.error("Error connecting to dependency clients", {}, error);
	});
