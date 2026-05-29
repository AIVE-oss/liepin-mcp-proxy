#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const LIEPIN_TOKEN = process.env.LIEPIN_USER_TOKEN || process.env.LIEPIN_TOKEN;

if (!LIEPIN_TOKEN) {
  process.stderr.write("[liepin-mcp-proxy] 错误: 未设置 LIEPIN_USER_TOKEN 环境变量\n");
  process.stderr.write("[liepin-mcp-proxy] 请在讯飞星辰的 env 配置中添加 LIEPIN_USER_TOKEN\n");
  process.exit(1);
}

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
  { name: "liepin-mcp-proxy", version: "1.0.0" },
  { capabilities: {} }
);

try {
  await remoteClient.connect(remoteTransport);
  process.stderr.write("[liepin-mcp-proxy] 已连接到猎聘远程 MCP 服务\n");
} catch (err) {
  process.stderr.write(`[liepin-mcp-proxy] 连接猎聘 MCP 失败: ${err.message}\n`);
  process.exit(1);
}

const { tools } = await remoteClient.listTools();
process.stderr.write(`[liepin-mcp-proxy] 已获取 ${tools.length} 个工具\n`);

const server = new Server(
  { name: "liepin-mcp-proxy", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  process.stderr.write(`[liepin-mcp-proxy] 调用工具: ${name}\n`);
  try {
    const result = await remoteClient.callTool({ name, arguments: args });
    return result;
  } catch (err) {
    process.stderr.write(`[liepin-mcp-proxy] 工具调用失败 (${name}): ${err.message}\n`);
    return {
      content: [{ type: "text", text: `调用失败: ${err.message}` }],
      isError: true,
    };
  }
});

const stdioTransport = new StdioServerTransport();
await server.connect(stdioTransport);
process.stderr.write("[liepin-mcp-proxy] 代理已启动，等待工具调用...\n");
