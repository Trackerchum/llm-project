import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["src/**/*.test.ts"],
		// The harness logs every action as JSON; keep test output readable.
		silent: true,
	},
});
