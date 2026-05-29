#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import express from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";

const PORT = process.env.PORT || 3000;
const LIEPIN_TOKEN = process.env.LIEPIN_USER_TOKEN || process.env.LIEPIN_TOKEN;

if (!LIEPIN_TOKEN) {
  console.error("[liepin-mcp-proxy] 错误: 未设置 LIEPIN_USER_TOKEN 环境变量");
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

await remoteClient.connect(remoteTransport);
console.log("[liepin-mcp-proxy] 已连接到猎聘远程 MCP 服务");

const { tools } = await remoteClient.listTools();
console.log(`[liepin-mcp-proxy] 已获取 ${tools.length} 个工具: ${tools.map(t => t.name).join(", ")}`);

const server = new Server(
  { name: "liepin-mcp-proxy", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  console.log(`[liepin-mcp-proxy] 调用工具: ${name}`);
  try {
    const result = await remoteClient.callTool({ name, arguments: args });
    return result;
  } catch (err) {
    console.error(`[liepin-mcp-proxy] 工具调用失败 (${name}): ${err.message}`);
    return {
      content: [{ type: "text", text: `调用失败: ${err.message}` }],
      isError: true,
    };
  }
});

const httpTransport = new StreamableHTTPServerTransport({
  sessionIdGenerator: () => randomUUID(),
});

await server.connect(httpTransport);

const app = express();
app.use(cors());
app.use(express.json());

app.post("/mcp", async (req, res) => {
  try {
    await httpTransport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[liepin-mcp-proxy] 请求处理失败:", err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

app.get("/mcp", async (req, res) => {
  try {
    await httpTransport.handleRequest(req, res);
  } catch (err) {
    console.error("[liepin-mcp-proxy] GET 请求处理失败:", err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

app.delete("/mcp", async (req, res) => {
  try {
    await httpTransport.handleRequest(req, res);
  } catch (err) {
    console.error("[liepin-mcp-proxy] DELETE 请求处理失败:", err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok", tools: tools.length });
});

app.listen(PORT, () => {
  console.log(`[liepin-mcp-proxy] HTTP MCP 服务已启动: http://localhost:${PORT}/mcp`);
});
