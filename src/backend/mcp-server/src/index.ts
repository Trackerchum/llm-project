// First: sets up telemetry (and loads .env) before anything that serves or makes HTTP requests is loaded.
import "./instrumentation";
import express from "express";
import cors from "cors";
import { MCPController } from "./controllers";
import { setupControllers, getDIClasses, setupGracefulShutdown } from "@Shared/controllers";
import { log } from "@Shared/logging";
import { MCP_SESSION_ID } from "@Shared/constants";

const app = express();
// Requests arrive through the NGINX proxy on a private Docker network. Trust its X-Forwarded-* headers so req.ip and
// req.secure describe the client, not the proxy.
app.set("trust proxy", "loopback, linklocal, uniquelocal");
app.use(express.json({ limit: "1mb" }));

const port = parseInt(process.env.API_PORT, 10);

const corsOrigin = process.env.CORS_ORIGIN ?? "*";
app.use(
	cors({
		origin: corsOrigin,
		credentials: true,
		methods: ["GET", "POST", "OPTIONS", "DELETE"],
		allowedHeaders: ["Content-Type", MCP_SESSION_ID],
		exposedHeaders: [MCP_SESSION_ID],
	}),
);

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

const mcpController = new MCPController("/mcp");

Promise.all([diClasses.redisClient.connect(), diClasses.mongoClient.connect()])
	.then(() => {
		setupControllers(app, [mcpController], diClasses);

		const httpServer = app.listen(port, () => {
			log.info("Listening", { port });
		});
		setupGracefulShutdown(httpServer, diClasses, {
			message: "Shutting down HTTP server...",
			onBeforeClose: () => {
				mcpController.closeTransports();
			},
		});
	})
	.catch((error) => {
		log.error("Error connecting to dependency clients", {}, error);
	});
