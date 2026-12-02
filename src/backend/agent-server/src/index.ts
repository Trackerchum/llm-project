import express from "express";
import * as dotenv from "dotenv";
import { HealthController } from "./controllers";

dotenv.config();

const app = express();
app.use(express.json({ limit: "1mb" }));

const port = parseInt(process.env.API_PORT, 10);

[new HealthController("/")].forEach((controller) => controller.setupRoutes(app));

const httpServer = app.listen(port, () => {
	console.log(`agent-server listening on port ${port}`);
});

const shutdown = (signal: NodeJS.Signals) => {
	console.log(`Received ${signal}. Shutting down agent-server...`);
	httpServer.close(() => process.exit(0));
	setTimeout(() => process.exit(1), 10000).unref();
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
