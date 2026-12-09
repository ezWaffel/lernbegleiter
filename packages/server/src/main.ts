#!/usr/bin/env node
/**
 * Startet den Lernbegleiter.
 *   node dist/main.js            Streamable HTTP auf http://127.0.0.1:3400/mcp
 *   node dist/main.js --stdio    für Claude Desktop
 *   node dist/main.js --phase0   nur der Ton-Test
 * Umgebung: PORT, HOST, ALLOWED_HOSTS (durch Komma getrennt, z. B. der Name eines Tunnels)
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { startHttp } from "./http.js";
import { createPhase0Server } from "./phase0.js";
import { createLernbegleiterServer } from "./server.js";
import { PlayerStore } from "./store.js";

const args = new Set(process.argv.slice(2));
const store = new PlayerStore();
const create = args.has("--phase0") ? () => createPhase0Server() : (session: string) => createLernbegleiterServer(store, session);

if (args.has("--stdio")) {
  // stdout gehört hier dem Protokoll, Meldungen gehen nach stderr.
  await create("stdio").connect(new StdioServerTransport());
  console.error("[lernbegleiter] bereit (stdio)");
} else {
  const port = Number(process.env.PORT ?? 3400);
  const host = process.env.HOST ?? "127.0.0.1";
  const allowedHosts = (process.env.ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const running = await startHttp(create, { port, host, allowedHosts });
  console.log(`[lernbegleiter] bereit: ${running.url}`);
  const stop = () => void running.close().then(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
