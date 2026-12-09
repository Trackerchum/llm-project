import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [react()],
	server: {
		// The UI alone on http://localhost:3000, and the port NGINX proxies to in Docker (src/proxy/nginx).
		port: 3000,
		strictPort: true,
		// Listen on every interface, so the frontend container can be reached from NGINX.
		host: true,
		watch: {
			// File change events don't reach a container from a Windows or macOS host's bind mount; poll instead.
			usePolling: process.env.CHOKIDAR_USEPOLLING === "true",
		},
	},
	build: {
		// Same folder Create React App built into, which .gitignore and .prettierignore already cover.
		outDir: "build",
	},
	test: {
		environment: "jsdom",
		setupFiles: ["src/setupTests.ts"],
		include: ["src/**/*.test.{ts,tsx}"],
		// Clear each mock's calls and implementation before every test, as Create React App's Jest setup did.
		mockReset: true,
		// Node 25 and later have a localStorage of their own, which hides jsdom's; turn it off.
		execArgv: ["--no-experimental-webstorage"],
	},
});
