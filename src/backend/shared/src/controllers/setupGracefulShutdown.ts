import { Server } from "http";
import { getTelemetry, log } from "../logging";
import { DependencyInjectedClasses } from "./BaseController";

interface SetupGracefulShutdownOptions {
	message?: string;
	timeoutMs?: number;
	onBeforeClose?: () => void | Promise<void>;
}

const setupGracefulShutdown = (
	httpServer: Server,
	diClasses: DependencyInjectedClasses,
	options?: SetupGracefulShutdownOptions,
) => {
	const message = options?.message ?? "Shutting down server...";
	const timeoutMs = options?.timeoutMs ?? 10000;
	const onBeforeClose = options?.onBeforeClose;
	let isShuttingDown = false;

	const shutdown = async (signal: NodeJS.Signals) => {
		if (isShuttingDown) {
			return;
		}

		isShuttingDown = true;
		log.info(message, { signal });

		try {
			await onBeforeClose?.();
		} catch (error) {
			log.error("Error during shutdown pre-close hook", {}, error);
		}

		const closeClientsAndExit = async () => {
			const closeResults = await Promise.allSettled([
				diClasses.redisClient.destroy(),
				diClasses.mongoClient.destroy(),
			]);
			const failures = closeResults.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
			failures.forEach((reason) => log.error("Error while closing dependency clients", {}, reason));

			// Send any spans still buffered before exiting.
			await getTelemetry()
				.shutdown()
				.catch((error) => log.error("Error while flushing telemetry", {}, error));
			process.exit(failures.length ? 1 : 0);
		};

		httpServer.close(() => {
			void closeClientsAndExit();
		});

		setTimeout(() => {
			log.error("Force exiting after shutdown timeout", { timeout_ms: timeoutMs });
			process.exit(1);
		}, timeoutMs).unref();
	};

	process.on("SIGINT", () => {
		void shutdown("SIGINT");
	});
	process.on("SIGTERM", () => {
		void shutdown("SIGTERM");
	});
};

export { setupGracefulShutdown };
