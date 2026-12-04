// index.ts imports this first, so tracing is set up before Express and the HTTP clients are loaded.
import * as dotenv from "dotenv";
import { startTelemetry } from "@Shared/logging";

dotenv.config();

startTelemetry({ serviceName: "identity-server" });
