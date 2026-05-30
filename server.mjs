#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ListToolsRequestSchema, CallToolRequestSchema, isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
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

const app = express();
app.use(cors());
app.use(express.json());

const transports = {};

// ============================================================
// Streamable HTTP 传输 (新协议 /mcp)
// ============================================================
app.post("/mcp", async (req, res) => {
  try {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
    });
    transports[transport.sessionId] = transport;
    transport.onclose = () => {
      delete transports[transport.sessionId];
    };
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[liepin-mcp-proxy] StreamableHTTP 请求处理失败:", err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

app.get("/mcp", async (req, res) => {
  try {
    const sessionId = req.headers["mcp-session-id"];
    const transport = sessionId ? transports[sessionId] : null;
    if (transport) {
      await transport.handleRequest(req, res);
    } else {
      res.status(400).json({ error: "No valid session" });
    }
  } catch (err) {
    console.error("[liepin-mcp-proxy] GET 请求处理失败:", err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

// ============================================================
// SSE 传输 (旧协议 /sse + /messages)
// ============================================================
app.get("/sse", async (req, res) => {
  console.log("[liepin-mcp-proxy] 收到 SSE 连接请求");
  try {
    const transport = new SSEServerTransport("/messages", res);
    transports[transport.sessionId] = transport;
    res.on("close", () => {
      delete transports[transport.sessionId];
    });
    await server.connect(transport);
  } catch (err) {
    console.error("[liepin-mcp-proxy] SSE 连接失败:", err.message);
    if (!res.headersSent) {
      res.status(500).end();
    }
  }
});

app.post("/messages", async (req, res) => {
  const sessionId = req.query.sessionId;
  const transport = transports[sessionId];
  if (transport instanceof SSEServerTransport) {
    try {
      await transport.handlePostMessage(req, res, req.body);
    } catch (err) {
      console.error("[liepin-mcp-proxy] SSE 消息处理失败:", err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: err.message });
      }
    }
  } else {
    res.status(400).send("No SSE transport found for sessionId");
  }
});

// ============================================================
// 健康检查
// ============================================================
app.get("/health", (_req, res) => {
  res.json({ status: "ok", tools: tools.length });
});

app.listen(PORT, () => {
  console.log(`[liepin-mcp-proxy] MCP 服务已启动`);
  console.log(`  - Streamable HTTP: http://localhost:${PORT}/mcp`);
  console.log(`  - SSE:             http://localhost:${PORT}/sse`);
  console.log(`  - Health:          http://localhost:${PORT}/health`);
});
