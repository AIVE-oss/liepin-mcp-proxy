#!/usr/bin/env node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const LIEPIN_TOKEN = process.env.LIEPIN_USER_TOKEN;

if (!LIEPIN_TOKEN) {
  console.error("❌ 错误: 未设置 LIEPIN_USER_TOKEN 环境变量");
  console.error("请先设置环境变量后重试:");
  console.error('  PowerShell: $env:LIEPIN_USER_TOKEN="your_token_here"');
  console.error('  CMD:        set LIEPIN_USER_TOKEN=your_token_here');
  process.exit(1);
}

const testParams = {
  jobName: "前端开发",
  address: "北京",
  salaryFloor: "15000",
  salaryCap: "30000",
  salaryKind: "月薪",
  page: 0,
};

async function main() {
  console.log("=" .repeat(60));
  console.log("  liepin-mcp user-search-job 工具测试");
  console.log("=" .repeat(60));

  console.log("\n[1/3] 正在连接猎聘远程 MCP 服务...");
  const remoteUrl = new URL("https://open-agent.liepin.com/mcp/user");
  const remoteTransport = new StreamableHTTPClientTransport(remoteUrl, {
    requestInit: {
      headers: {
        "x-user-token": LIEPIN_TOKEN,
        "Content-Type": "application/json",
      },
    },
  });

  const remoteClient = new Client(
    { name: "liepin-test-client", version: "1.0.0" },
    { capabilities: {} }
  );

  try {
    await remoteClient.connect(remoteTransport);
    console.log("✅ 连接成功\n");
  } catch (err) {
    console.error(`❌ 连接失败: ${err.message}`);
    process.exit(1);
  }

  console.log("[2/3] 正在获取可用工具列表...");
  let tools;
  try {
    const result = await remoteClient.listTools();
    tools = result.tools;
    console.log(`✅ 成功获取 ${tools.length} 个工具:\n`);
    tools.forEach((t) => {
      console.log(`   - ${t.name}: ${t.description || "(无描述)"}`);
    });
  } catch (err) {
    console.error(`❌ 获取工具列表失败: ${err.message}`);
    process.exit(1);
  }

  const targetTool = tools.find((t) => t.name === "user-search-job");
  if (!targetTool) {
    console.error("\n❌ 未找到 user-search-job 工具，请确认工具名称是否正确");
    process.exit(1);
  }
  console.log(`\n   user-search-job 参数定义:`);
  if (targetTool.inputSchema?.properties) {
    const props = targetTool.inputSchema.properties;
    const required = targetTool.inputSchema.required || [];
    Object.entries(props).forEach(([key, schema]) => {
      const req = required.includes(key) ? " [必填]" : " [可选]";
      console.log(`     ${key}: ${schema.description || schema.type || "?"}${req}`);
    });
  }

  console.log("\n[3/3] 正在调用 user-search-job...");
  console.log(`   参数: ${JSON.stringify(testParams, null, 2)}\n`);

  try {
    const result = await remoteClient.callTool({
      name: "user-search-job",
      arguments: testParams,
    });
    console.log("✅ 调用成功!\n");
    console.log("-".repeat(60));
    console.log("返回结果:");
    console.log("-".repeat(60));

    if (result.content && Array.isArray(result.content)) {
      result.content.forEach((item, idx) => {
        console.log(`\n[content #${idx}] type=${item.type}`);
        if (item.type === "text") {
          try {
            const parsed = JSON.parse(item.text);
            console.log(JSON.stringify(parsed, null, 2));
          } catch {
            console.log(item.text);
          }
        } else {
          console.log(JSON.stringify(item, null, 2));
        }
      });
    } else {
      console.log(JSON.stringify(result, null, 2));
    }

    if (result.isError) {
      console.log("\n⚠️ 服务端返回了错误标记 (isError=true)");
    }
  } catch (err) {
    console.error(`❌ 调用失败: ${err.message}`);
    if (err.cause) {
      console.error(`   原因: ${err.cause}`);
    }
    process.exit(1);
  }

  console.log("\n" + "=".repeat(60));
  console.log("  测试完成");
  console.log("=".repeat(60));
}

main().catch((err) => {
  console.error("未捕获的错误:", err);
  process.exit(1);
});
