import { defineConfig } from "tsup";
import { serviceBundleConfig } from "../telemetry/src/bundling";

export default defineConfig(serviceBundleConfig);
