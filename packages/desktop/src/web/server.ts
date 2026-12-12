/**
 * Die Web-Version: dieselbe Oberfläche wie die Desktop-App, nur im Browser statt im eigenen Fenster.
 *
 *   npm run web            startet den Lernbegleiter und öffnet http://127.0.0.1:3402
 *
 * Der Kern (Claude im Hintergrund, Player-Werkzeuge, gespeicherte Gespräche) ist derselbe wie in der
 * Desktop-App. Statt der Electron-Brücke spricht das Fenster über HTTP mit ihm: Aufrufe als POST an
 * /api/<name>, Ereignisse als Server-Sent Events von /api/events.
 *
 * Erreichbar nur auf diesem Rechner (127.0.0.1). Gegen fremde Webseiten: nur der eigene Hostname
 * (DNS-Rebinding), nur der eigene Origin und ein eigener Header (erzwingt bei fremden Seiten eine
 * CORS-Vorabfrage, die nie beantwortet wird).
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import type { ChatEvent } from "../shared.js";
import { LernbegleiterCore, type CoreMessage } from "../main/core.js";

export const API_HEADER = "x-lernbegleiter";

/** Derselbe Datenordner wie die Desktop-App, damit beide dieselben Gespräche sehen. */
export function defaultDataDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.LERNBEGLEITER_USERDATA) return env.LERNBEGLEITER_USERDATA;
  const home = env.USERPROFILE ?? env.HOME ?? homedir();
  if (platform === "win32") return join(env.APPDATA ?? join(home, "AppData", "Roaming"), "Lernbegleiter");
  if (platform === "darwin") return join(home, "Library", "Application Support", "Lernbegleiter");
  return join(env.XDG_CONFIG_HOME ?? join(home, ".config"), "Lernbegleiter");
}

/** Wie in der Desktop-App (index.html), zusätzlich als Header, weil der Browser das Fenster nicht abschottet. */
const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; worker-src 'self' blob:; connect-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://huggingface.co https://*.hf.co https://api.elevenlabs.io; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".wasm": "application/wasm",
};

const MAX_BODY = 4 * 1024 * 1024;
/** Nachrichten mit Dateien: 22 MB Dateien werden als base64 gut 29 MB groß. */
const MAX_SEND_BODY = 32 * 1024 * 1024;

class TooLarge extends Error {}

function readJson(req: IncomingMessage, max = MAX_BODY): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      // Zu groß: nichts mehr aufheben, aber zu Ende lesen, damit die Antwort (413) noch ankommt.
      // Wer viel mehr schickt, wird abgehängt.
      if (size > max) {
        chunks.length = 0;
        if (size > max * 2) req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      if (size > max) return reject(new TooLarge("zu groß"));
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : []);
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
    req.on("close", () => size > max && reject(new TooLarge("zu groß")));
  });
}

export interface WebOptions {
  /** 0: ein freier Port (für Tests). */
  port: number;
  dataDir: string;
  /** Ordner mit dem gebauten Fenster (dist/renderer). */
  root: string;
  model?: string;
}

export interface WebServer {
  url: string;
  close(): Promise<void>;
}

export async function startWeb(o: WebOptions): Promise<WebServer> {
  const clients = new Set<ServerResponse>();
  const write = (res: ServerResponse, name: string, data: unknown) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  const broadcast = (m: CoreMessage) => {
    for (const res of clients) {
      if (m.kind === "chat") write(res, "chat", m.event);
      else if (m.kind === "show") write(res, "show", m.scene);
      else if (m.kind === "connection") write(res, "connection", m.event);
      else write(res, "command", { playerId: m.playerId, command: m.command });
    }
  };
  const core = await LernbegleiterCore.create({ dataDir: o.dataDir, mcpFile: "mcp-web.json", ...(o.model ? { model: o.model } : {}), out: broadcast });
  let started = false;
  let port = o.port;
  const hosts = () => [`127.0.0.1:${port}`, `localhost:${port}`];

  // Jeder Aufruf der Brücke, genau wie in der Desktop-App (preload.ts).
  const calls: Record<string, (...args: unknown[]) => unknown> = {
    send: (text, shown, files) => core.send(text, shown, files),
    reset: () => core.reset(),
    currentChat: () => core.currentChat(),
    listChats: () => core.listChats(),
    openChat: (id) => core.openChat(id),
    newChat: () => core.newChat(),
    deleteChat: (id) => core.deleteChat(id),
    restoreScene: (playerId, scene) => core.restoreScene(playerId, scene),
    report: (playerId, state, question) => core.report(playerId, state, question),
    // Einstellungen > Verbindungen. Eine Dateiauswahl gibt es im Browser nicht: der Pfad wird eingetippt.
    connection: () => core.connections.info(),
    rescan: async () => (await core.connections.refresh(), core.connections.info()),
    setClaudePath: (path) => core.connections.setClaudePath(path),
    install: (method) => core.connections.install(method),
    login: () => core.connections.login(),
    taskInput: (text) => core.connections.taskInput(text),
    cancelTask: () => core.connections.cancelTask(),
    addToPath: () => core.connections.addToPath(),
    saveApiKey: (key) => core.connections.saveApiKey(key),
    deleteApiKey: () => core.connections.deleteApiKey(),
    setMode: (mode) => core.connections.setMode(mode),
  };

  const json = (res: ServerResponse, status: number, body: unknown) =>
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(body ?? null));

  function serveFile(path: string, res: ServerResponse): void {
    const rel = normalize(decodeURIComponent(path === "/" ? "/index.html" : path)).replace(/^([\\/])+/, "");
    const file = join(o.root, rel);
    if (!file.startsWith(o.root + sep) || !existsSync(file)) return void res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Nicht gefunden");
    let body: Buffer;
    try {
      body = readFileSync(file);
    } catch {
      return void res.writeHead(404).end();
    }
    res
      .writeHead(200, {
        "content-type": TYPES[extname(file)] ?? "application/octet-stream",
        "content-security-policy": CSP,
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        // Kamera, Mikrofon und Co. braucht der Player nicht (wie in der Desktop-App).
        "permissions-policy": "camera=(), microphone=(), geolocation=()",
        "cache-control": rel.startsWith("assets") ? "public, max-age=31536000, immutable" : "no-cache",
      })
      .end(body);
  }

  const http = createServer(async (req, res) => {
    try {
      // Gegen DNS-Rebinding: nur genau diese Adressen.
      if (!hosts().includes(String(req.headers.host))) return void res.writeHead(403).end("Forbidden host");
      const url = new URL(req.url ?? "/", "http://x");

      if (url.pathname === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
        res.write(": Lernbegleiter\n\n");
        clients.add(res);
        req.on("close", () => clients.delete(res));
        // Wer später dazukommt (neuer Tab, neu geladen), erfährt, wie es um Claude steht.
        for (const e of core.snapshot() as ChatEvent[]) write(res, "chat", e);
        // Claude startet, sobald das erste Fenster da ist (wie in der Desktop-App).
        if (!started) {
          started = true;
          void core.start();
        }
        return;
      }

      if (url.pathname.startsWith("/api/")) {
        if (req.method !== "POST") return json(res, 405, { error: "Nur POST" });
        const origin = req.headers.origin;
        if (origin !== undefined && !hosts().some((h) => origin === `http://${h}`)) return json(res, 403, { error: "Fremder Origin" });
        if (req.headers[API_HEADER] !== "1") return json(res, 403, { error: "Header fehlt" });
        const fn = calls[url.pathname.slice(5)];
        if (!fn) return json(res, 404, { error: "Unbekannt" });
        let args: unknown;
        try {
          args = await readJson(req, fn === calls.send ? MAX_SEND_BODY : MAX_BODY);
        } catch (error) {
          if (error instanceof TooLarge) return json(res, 413, { error: "Die Nachricht ist zu groß. Schick weniger oder kleinere Dateien." });
          throw error;
        }
        return json(res, 200, { result: await fn(...(Array.isArray(args) ? args : [])) });
      }

      if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();
      serveFile(url.pathname, res);
    } catch (error) {
      console.error("[lernbegleiter] Anfrage fehlgeschlagen:", error);
      if (!res.headersSent) json(res, 500, { error: "Interner Fehler" });
    }
  });

  // Hält die Ereignis-Verbindungen offen, auch hinter Proxys und Virenscannern.
  const ping = setInterval(() => {
    for (const res of clients) res.write(": ping\n\n");
  }, 25_000);
  ping.unref();

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(o.port, "127.0.0.1", () => resolve());
  });
  port = (http.address() as { port: number }).port;

  return {
    url: `http://127.0.0.1:${port}/`,
    async close() {
      clearInterval(ping);
      for (const res of clients) res.end();
      clients.clear();
      await core.close();
      http.closeAllConnections();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}

/** Öffnet die Adresse im Standardbrowser. */
function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === "win32" ? ["cmd", ["/c", "start", '""', url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => {}).unref();
  } catch {
    // Kein Browser zu finden: die Adresse steht ja in der Konsole.
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const portArg = argv.find((a) => /^--port=\d+$/.test(a));
  const port = Number(portArg?.split("=")[1] ?? process.env.LERNBEGLEITER_PORT ?? 3402);
  const server = await startWeb({
    port,
    dataDir: defaultDataDir(),
    root: join(__dirname, "renderer"),
    ...(process.env.LERNBEGLEITER_MODEL ? { model: process.env.LERNBEGLEITER_MODEL } : {}),
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} ist belegt. Läuft der Lernbegleiter schon? Sonst: npm run web -- --port=3410`);
      process.exit(1);
    }
    throw error;
  });
  console.log(`Lernbegleiter läuft: ${server.url}`);
  console.log("Beenden mit Strg+C.");
  if (!argv.includes("--no-open") && !process.env.LERNBEGLEITER_NO_BROWSER) openBrowser(server.url);
  const quit = () => void server.close().finally(() => process.exit(0));
  process.on("SIGINT", quit);
  process.on("SIGTERM", quit);
}

if (require.main === module) void main();
