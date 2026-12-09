import { randomUUID } from "node:crypto";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hostHeaderValidation } from "@modelcontextprotocol/sdk/server/middleware/hostHeaderValidation.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import cors from "cors";
import express from "express";

export interface HttpOptions {
  port: number;
  host: string;
  /** Zusätzlich erlaubte Host-Namen (z. B. der Name eines Tunnels). */
  allowedHosts?: string[];
}

/** Längste Leerlaufzeit einer Sitzung, danach wird sie geschlossen. */
const SESSION_IDLE_MS = 6 * 60 * 60 * 1000;
const MAX_SESSIONS = 500;

/**
 * Startet den MCP-Endpunkt unter /mcp (Streamable HTTP, mit Sitzungen).
 * Für jede Sitzung entsteht eine eigene McpServer-Instanz.
 */
export async function startHttp(
  createServer: (sessionId: string) => McpServer,
  options: HttpOptions,
): Promise<{ url: string; port: number; close(): Promise<void> }> {
  const localNames = ["localhost", "127.0.0.1", "[::1]"];
  const app = express();
  app.use(hostHeaderValidation([...localNames, ...(options.allowedHosts ?? [])]));
  // Aus dem Browser darf nur der Chat-Simulator auf diesem Rechner zugreifen. Claude ruft ohne Browser auf.
  app.use(cors({ origin: /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, exposedHeaders: ["Mcp-Session-Id", "Mcp-Protocol-Version"] }));
  app.use(express.json({ limit: "2mb" }));

  const sessions = new Map<string, { transport: StreamableHTTPServerTransport; server: McpServer; used: number }>();

  const closeSession = (id: string) => {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    void session.server.close().catch(() => {});
  };

  const sweep = setInterval(() => {
    const limit = Date.now() - SESSION_IDLE_MS;
    for (const [id, s] of sessions) if (s.used < limit) closeSession(id);
  }, 60_000);
  sweep.unref();

  const handle: express.RequestHandler = async (req, res) => {
    try {
      const header = req.headers["mcp-session-id"];
      const id = typeof header === "string" ? header : undefined;
      const known = id ? sessions.get(id) : undefined;
      if (known) {
        known.used = Date.now();
        await known.transport.handleRequest(req, res, req.body);
        return;
      }
      if (req.method === "POST" && !id && isInitializeRequest(req.body)) {
        const newId = randomUUID();
        const server = createServer(newId);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => newId,
          onsessioninitialized: (sid) => {
            sessions.set(sid, { transport, server, used: Date.now() });
            if (sessions.size > MAX_SESSIONS) {
              const oldest = [...sessions].sort((a, b) => a[1].used - b[1].used)[0];
              if (oldest) closeSession(oldest[0]);
            }
          },
          onsessionclosed: (sid) => closeSession(sid),
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      }
      // Unbekannte Sitzung: 404, damit der Client laut Spezifikation neu initialisiert.
      res.status(id ? 404 : 400).json({
        jsonrpc: "2.0",
        error: { code: id ? -32001 : -32000, message: id ? "Session not found" : "Bad Request: no session" },
        id: null,
      });
    } catch (error) {
      console.error("[lernbegleiter] Anfrage fehlgeschlagen:", error);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
      }
    }
  };

  app.post("/mcp", handle);
  app.get("/mcp", handle);
  app.delete("/mcp", handle);

  const http = await new Promise<HttpServer>((resolve, reject) => {
    const s = app.listen(options.port, options.host, () => resolve(s));
    s.on("error", reject);
  });
  const port = (http.address() as AddressInfo).port;
  return {
    url: `http://${options.host}:${port}/mcp`,
    port,
    async close() {
      clearInterval(sweep);
      for (const id of [...sessions.keys()]) closeSession(id);
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
