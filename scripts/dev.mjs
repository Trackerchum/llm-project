#!/usr/bin/env node
// Starts the development environment. Runs on Windows, macOS and Linux with plain Node (no dependencies).
//
//   npm run dev                 docker compose up --build, giving Ollama an NVIDIA GPU if Docker can reach one
//   npm run dev -- --gpu        always give Ollama the GPU (fails to start if Docker can't reach one)
//   npm run dev -- --no-gpu     run Ollama on the CPU even if a GPU is available
//
// Any other arguments are passed on to `docker compose up`, e.g. `npm run dev -- --detach`.

import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const baseFile = "docker-compose.development.yml";
const gpuFile = "docker-compose.gpu.yml";

const args = process.argv.slice(2);
const forceGpu = args.includes("--gpu");
const forceCpu = args.includes("--no-gpu");
const composeArgs = args.filter((arg) => arg !== "--gpu" && arg !== "--no-gpu");

if (forceGpu && forceCpu) {
    console.error("Pass either --gpu or --no-gpu, not both.");
    process.exit(1);
}

// Docker only knows whether it can hand a container a GPU by trying, so start a throwaway container
// from the Ollama image with one attached. The image is pulled here if missing; compose needs it anyway.
function dockerCanUseNvidiaGpu() {
    const compose = readFileSync(join(root, baseFile), "utf8");
    const image = /image:\s*(ollama\/ollama:\S+)/.exec(compose)?.[1];
    if (!image) return false;

    const quiet = { cwd: root, stdio: "ignore" };
    if (spawnSync("docker", ["image", "inspect", image], quiet).status !== 0) {
        console.log(`Pulling ${image} to check for a GPU`);
        if (spawnSync("docker", ["pull", image], { cwd: root, stdio: "inherit" }).status !== 0) return false;
    }
    return spawnSync("docker", ["run", "--rm", "--gpus", "all", "--entrypoint", "true", image], quiet).status === 0;
}

let useGpu;
if (forceCpu) {
    useGpu = false;
    console.log("GPU: disabled with --no-gpu, Ollama will run on the CPU");
} else if (forceGpu) {
    useGpu = true;
    console.log("GPU: forced on with --gpu");
} else {
    useGpu = dockerCanUseNvidiaGpu();
    console.log(
        useGpu
            ? "GPU: NVIDIA GPU found, Ollama will use it"
            : "GPU: none available to Docker, Ollama will run on the CPU (see README: Running the LLM on a GPU)",
    );
}

const files = ["-f", baseFile, ...(useGpu ? ["-f", gpuFile] : [])];
const child = spawn("docker", ["compose", ...files, "up", "--build", ...composeArgs], { cwd: root, stdio: "inherit" });

// Ctrl+C reaches docker compose directly (same console), which stops the containers and exits. Stay alive until it has.
process.on("SIGINT", () => {});
process.on("SIGTERM", () => child.kill("SIGTERM"));
child.on("error", (error) => {
    console.error(`Could not run docker: ${error.message}`);
    process.exit(1);
});
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
