import { OllamaClient, OllamaModelOptions } from "../../src/ollama";
import { createConsoleTelemetry, setTelemetry } from "../../src/telemetry";

/**
 * Settings for the evals, from the environment. Evalite also loads a `.env` file from the agent server's folder, but
 * the one `npm run setup` creates points at Ollama by its Docker name, so these use their own variables.
 *
 * - `EVAL_OLLAMA_URL`: where Ollama is. Docker Compose publishes it on localhost:11434.
 * - `EVAL_MODELS`: comma-separated models to evaluate. Each eval runs once per model.
 * - `EVAL_NUM_CTX`: the context window for chat requests, as `OLLAMA_NUM_CTX` sets it for the agent.
 */
const ollamaUrl = process.env.EVAL_OLLAMA_URL?.trim() || "http://localhost:11434";

const models = (process.env.EVAL_MODELS ?? "lfm3:1.7b")
	.split(",")
	.map((model) => model.trim())
	.filter(Boolean);

const numCtx = Number(process.env.EVAL_NUM_CTX) || 8192;

/** The agent logs every step as JSON. In evals only problems are worth seeing. */
setTelemetry(createConsoleTelemetry({ serviceName: "agent-evals", level: "warn" }));

const ollama = new OllamaClient(ollamaUrl);

/** Model parameters sent with chat requests, as the agent sends them. */
const modelOptions: OllamaModelOptions = { num_ctx: numCtx };

/** One variant per model, for `evalite.each`, so the UI compares models side by side. */
const modelVariants = models.map((model) => ({ name: model, input: model }));

export { ollama, modelOptions, modelVariants, numCtx };
