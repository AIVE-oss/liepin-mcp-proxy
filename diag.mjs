#!/usr/bin/env node
import { spawn } from "node:child_process";
import { writeFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const logFile = join(__dirname, "mcp-diag.log");

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    appendFileSync(logFile, line);
  } catch {}
}

writeFileSync(logFile, `=== MCP 诊断日志 ${new Date().toISOString()} ===\n`);

log(`cwd: ${process.cwd()}`);
log(`script: ${__dirname}`);
log(`node version: ${process.version}`);
log(`platform: ${process.platform}`);
log(`LIEPIN_USER_TOKEN set: ${!!process.env.LIEPIN_USER_TOKEN}`);
log(`LIEPIN_TOKEN set: ${!!process.env.LIEPIN_TOKEN}`);

const token = process.env.LIEPIN_USER_TOKEN || process.env.LIEPIN_TOKEN;
if (!token) {
  log("ERROR: 无 token");
  process.stderr.write("[diag] 错误: 无 token\n");
  process.exit(1);
}

log("token OK, spawning index.mjs...");

const child = spawn(process.execPath, [join(__dirname, "index.mjs")], {
  cwd: __dirname,
  env: process.env,
  stdio: ["pipe", "pipe", "pipe"],
});

log(`child pid: ${child.pid}`);

child.stdout.on("data", (chunk) => {
  const s = chunk.toString();
  log(`[stdout] ${s.replace(/\n/g, " ")}`);
  process.stdout.write(s);
});

child.stderr.on("data", (chunk) => {
  const s = chunk.toString();
  log(`[stderr] ${s.replace(/\n/g, " ")}`);
  process.stderr.write(s);
});

child.on("exit", (code) => {
  log(`child exit code: ${code}`);
});

child.on("error", (err) => {
  log(`child error: ${err.message}`);
});
