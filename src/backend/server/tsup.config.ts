import { defineConfig } from "tsup";
import { tracedBundleOptions } from "../telemetry/src/bundling";

export default defineConfig((options) => {
	const isDev = options.env?.["NODE_ENV"] === "dev";
	return {
		entry: ["src/index.ts"],
		target: "node22",
		platform: "node",
		format: ["cjs"],
		outDir: undefined,
		esbuildOptions: (options) => {
			options.outfile = "build/server.js";
		},
		sourcemap: true,
		watch: isDev,
		// One file with every package in it, except those tracing patches as they load, which are required from
		// node_modules at runtime.
		...tracedBundleOptions(),
	};
});
