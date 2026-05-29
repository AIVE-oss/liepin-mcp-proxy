#!/usr/bin/env node
import { spawn } from "node:child_process";

const TOKEN = process.env.LIEPIN_USER_TOKEN || process.env.LIEPIN_TOKEN;
if (!TOKEN) {
  console.error("❌ 未设置 LIEPIN_USER_TOKEN 环境变量");
  process.exit(1);
}

console.log("=".repeat(60));
console.log("  模拟讯飞平台 stdio MCP 连接测试");
console.log("=".repeat(60));

const child = spawn("node", ["index.mjs"], {
  cwd: process.cwd(),
  env: { ...process.env, LIEPIN_USER_TOKEN: TOKEN },
  stdio: ["pipe", "pipe", "pipe"],
});

let stdoutBuf = "";
let stderrBuf = "";
let nextId = 1;
const pending = new Map();

function sendRequest(method, params) {
  const id = nextId++;
  const msg = { jsonrpc: "2.0", id, method, params };
  const line = JSON.stringify(msg) + "\n";
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    child.stdin.write(line);
  });
}

function waitFor(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

child.stdout.on("data", (chunk) => {
  stdoutBuf += chunk.toString();
  let idx;
  while ((idx = stdoutBuf.indexOf("\n")) !== -1) {
    const line = stdoutBuf.slice(0, idx).trim();
    stdoutBuf = stdoutBuf.slice(idx + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id).resolve(msg);
        pending.delete(msg.id);
      } else if (msg.method) {
        console.log("[服务端通知]", msg.method);
      }
    } catch {
      console.log("[stdout]", line);
    }
  }
});

child.stderr.on("data", (chunk) => {
  stderrBuf += chunk.toString();
  let idx;
  while ((idx = stderrBuf.indexOf("\n")) !== -1) {
    const line = stderrBuf.slice(0, idx).trim();
    stderrBuf = stderrBuf.slice(idx + 1);
    if (line) console.log("[stderr]", line);
  }
});

child.on("exit", (code) => {
  if (code !== 0 && code !== null) {
    console.error(`\n❌ 子进程异常退出，code=${code}`);
    process.exit(1);
  }
});

async function main() {
  console.log("\n[1/3] 等待服务初始化...");
  await waitFor(2000);

  console.log("\n[2/3] 发送 tools/list 请求...");
  const listResult = await sendRequest("tools/list");
  if (listResult.error) {
    console.error("❌ tools/list 失败:", listResult.error);
    child.kill();
    process.exit(1);
  }
  const tools = listResult.result?.tools || [];
  console.log(`✅ 获取到 ${tools.length} 个工具:`);
  tools.forEach((t) => console.log(`   - ${t.name}`));

  const hasSearchJob = tools.some((t) => t.name === "user-search-job");
  if (!hasSearchJob) {
    console.error("❌ 未找到 user-search-job 工具");
    child.kill();
    process.exit(1);
  }

  console.log("\n[3/3] 发送 tools/call (user-search-job)...");
  const callResult = await sendRequest("tools/call", {
    name: "user-search-job",
    arguments: {
      jobName: "前端开发",
      address: "北京",
      salaryFloor: "15000",
      salaryCap: "30000",
      salaryKind: "月薪",
      page: 0,
    },
  });

  if (callResult.error) {
    console.error("❌ 工具调用失败:", callResult.error);
    child.kill();
    process.exit(1);
  }

  const content = callResult.result?.content;
  if (content && content[0]?.type === "text") {
    try {
      const parsed = JSON.parse(content[0].text);
      const list = parsed.data?.list || [];
      console.log(`✅ 调用成功，返回 ${list.length} 条职位`);
      list.slice(0, 3).forEach((job) => {
        console.log(`   ${job.jobName} @ ${job.company} — ${job.salary}`);
      });
      if (list.length > 3) console.log(`   ... 共 ${list.length} 条`);
    } catch {
      console.log("✅ 调用成功，返回文本内容");
      console.log(content[0].text.slice(0, 200));
    }
  } else {
    console.log("✅ 调用成功，返回结果:");
    console.log(JSON.stringify(callResult.result, null, 2).slice(0, 500));
  }

  console.log("\n" + "=".repeat(60));
  console.log("  stdio 连接测试全部通过");
  console.log("=".repeat(60));

  child.kill();
  process.exit(0);
}

main().catch((err) => {
  console.error("未捕获错误:", err);
  child.kill();
  process.exit(1);
});
