#!/usr/bin/env node
// One-time local setup. Runs on Windows, macOS and Linux with plain Node (no dependencies).
//
//   npm run setup             create missing .env files from their .env.template
//   npm run setup -- --force  overwrite existing .env files with the templates

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const force = process.argv.includes("--force");
const skipDirs = new Set(["node_modules", "build", "dist", ".git"]);

let problems = 0;
const ok = (msg) => console.log(`  ok    ${msg}`);
const warn = (msg) => {
    problems++;
    console.log(`  warn  ${msg}`);
};

// --- Node ---------------------------------------------------------------------
console.log("Checking tools");
const required = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).engines?.node ?? "";
const requiredMajor = Number(/\d+/.exec(required)?.[0] ?? 0);
const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor >= requiredMajor) ok(`Node ${process.versions.node}`);
else warn(`Node ${process.versions.node} found, ${required} required`);

// --- Docker -------------------------------------------------------------------
const run = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" });
const docker = run("docker", ["--version"]);
if (docker.status !== 0) {
    warn("Docker not found. Install Docker Desktop: https://www.docker.com/products/docker-desktop/");
} else {
    ok(docker.stdout.trim());
    if (run("docker", ["compose", "version"]).status !== 0) warn("Docker Compose v2 (`docker compose`) not found");
    if (run("docker", ["info"]).status !== 0) warn("Docker is installed but not running. Start Docker Desktop");
}

// --- .env files ---------------------------------------------------------------
function findTemplates(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return skipDirs.has(entry.name) ? [] : findTemplates(path);
        return entry.name === ".env.template" ? [path] : [];
    });
}

console.log("\nCreating .env files");
for (const template of findTemplates(join(root, "src"))) {
    const env = join(dirname(template), ".env");
    const name = relative(root, env).split("\\").join("/");
    if (existsSync(env) && !force) {
        ok(`${name} already exists, left as is`);
        continue;
    }
    copyFileSync(template, env);
    ok(`${name} ${force ? "written" : "created"} from template`);
}

console.log(
    problems
        ? `\nSetup finished with ${problems} warning(s). Fix them, then run: npm run dev`
        : "\nSetup complete. Start everything with: npm run dev",
);
