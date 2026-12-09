import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: [
			{ find: /^@Shared\/(.*)$/, replacement: fileURLToPath(new URL("../shared/src/$1", import.meta.url)) },
			{
				find: /^@AgentContracts$/,
				replacement: fileURLToPath(new URL("../agent-server/src/contracts", import.meta.url)),
			},
		],
	},
	test: {
		include: ["src/**/*.test.ts"],
		silent: true,
	},
});
