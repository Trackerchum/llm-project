import { defineConfig } from "evalite/config";

export default defineConfig({
	// Models on a CPU, or a large model on a small GPU, can take minutes over one case.
	testTimeout: 10 * 60 * 1000,
	// Ollama answers one request per model at a time by default; more would only queue and blur the timings.
	maxConcurrency: 1,
	// Results are kept in memory and shown in the UI while it runs. SQLite storage needs a native module.
	cache: false,
});
