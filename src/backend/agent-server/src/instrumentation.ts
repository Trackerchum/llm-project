/**
 * Chooses the telemetry implementation. index.ts imports this before anything else, so tracing is set up before
 * Express and the HTTP clients are loaded.
 *
 * The rest of the agent knows only the contracts in ./telemetry. To use another implementation, or none (the
 * built-in console one), change this file: if the agent is moved out of this repository without
 * @untitled-llm-project/telemetry, delete the two lines that start it.
 */
import * as dotenv from "dotenv";
import { startTelemetry } from "@untitled-llm-project/telemetry";
import { setTelemetry, Telemetry } from "./telemetry";

dotenv.config();

// Typed with the agent's own contract, so the build fails if the package stops satisfying it.
const telemetry: Telemetry = startTelemetry({ serviceName: "agent-server" });
setTelemetry(telemetry);
