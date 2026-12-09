/**
 * Der Lernbegleiter-MCP-Server, nur für Claude Code auf diesem Rechner: lauscht auf 127.0.0.1 und
 * verlangt ein zufälliges Kennwort, damit keine Webseite und kein anderes Programm mitspielt.
 */
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";

export interface LocalMcp {
  url: string;
  token: string;
  close(): Promise<void>;
}

const MAX_BODY = 4 * 1024 * 1024;

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("zu groß"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      try {
        resolve(text ? JSON.parse(text) : undefined);
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

const deny = (res: ServerResponse, status: number, message: string) => {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
};

export async function startLocalMcp(createServer_: () => McpServer): Promise<LocalMcp> {
  const token = randomBytes(24).toString("hex");
  const expected = Buffer.from(`Bearer ${token}`);
  const sessions = new Map<string, { transport: StreamableHTTPServerTransport; server: McpServer }>();
  let port = 0;

  const http = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname !== "/mcp") return deny(res, 404, "Not found");
      // Gegen DNS-Rebinding: nur genau diese Adresse.
      if (req.headers.host !== `127.0.0.1:${port}`) return deny(res, 403, "Forbidden host");
      const auth = Buffer.from(String(req.headers.authorization ?? ""));
      if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return deny(res, 401, "Unauthorized");

      const id = typeof req.headers["mcp-session-id"] === "string" ? req.headers["mcp-session-id"] : undefined;
      const body = req.method === "POST" ? await readBody(req) : undefined;
      const known = id ? sessions.get(id) : undefined;
      if (known) return void (await known.transport.handleRequest(req, res, body));
      if (req.method === "POST" && !id && isInitializeRequest(body)) {
        const server = createServer_();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => void sessions.set(sid, { transport, server }),
          onsessionclosed: (sid) => {
            sessions.delete(sid);
            void server.close().catch(() => {});
          },
        });
        await server.connect(transport);
        return void (await transport.handleRequest(req, res, body));
      }
      deny(res, id ? 404 : 400, id ? "Session not found" : "No session");
    } catch (error) {
      console.error("[lernbegleiter] MCP-Anfrage fehlgeschlagen:", error);
      if (!res.headersSent) deny(res, 500, "Internal error");
    }
  });
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(0, "127.0.0.1", () => resolve());
  });
  port = (http.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    token,
    async close() {
      for (const s of sessions.values()) await s.server.close().catch(() => {});
      sessions.clear();
      http.closeAllConnections();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}
