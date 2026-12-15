/**
 * Ein nachgestellter Claude Code für Tests: spricht stream-json wie das Original und ruft über die
 * mitgegebene MCP-Konfiguration die echten Lernbegleiter-Werkzeuge auf. Kostet kein Kontingent.
 * Nachrichten: ein neues Thema -> show_explanation (Bubblesort); mit [Player-Stand] -> insert_steps;
 * "FEHLER-LOGIN" -> Anmeldefehler wie bei Claude Code; "SITZUNG?" -> nennt Sitzung und ob fortgesetzt wurde.
 * Außerdem: --version, auth status, auth login. Mit LERNBEGLEITER_FAKE_AUTH=<Datei> ist der Fake erst
 * angemeldet, wenn in der Datei "ja" steht; auth login schreibt das hinein.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { EXAMPLES } from "@lernbegleiter/player/examples";

const argv = process.argv.slice(2);
if (argv[0] === "--version") {
  console.log("9.9.9 (Claude Code)");
  process.exit(0);
}
if (argv[0] === "auth") {
  const file = process.env.LERNBEGLEITER_FAKE_AUTH;
  const loggedIn = () => !file || (() => { try { return readFileSync(file, "utf8").trim() === "ja"; } catch { return false; } })();
  if (argv[1] === "status") {
    console.log(JSON.stringify({ loggedIn: loggedIn() }));
    process.exit(loggedIn() ? 0 : 1);
  }
  if (argv[1] === "login") {
    console.log("Opening browser to sign in…\nIf the browser didn't open, visit: https://claude.ai/oauth/authorize?code=true&fake=1");
    setTimeout(() => {
      if (file) writeFileSync(file, "ja");
      console.log("Login successful.");
      process.exit(0);
    }, 300);
  }
}
if (argv[0] === "auth") await new Promise(() => {});
const config = JSON.parse(readFileSync(argv[argv.indexOf("--mcp-config") + 1], "utf8")).mcpServers.lernbegleiter;
for (const flag of ["--input-format", "--output-format", "--tools", "--strict-mcp-config", "--allowedTools", "--system-prompt-file", "--permission-mode"]) {
  if (!argv.includes(flag)) throw new Error(`Schalter fehlt: ${flag}`);
}

const out = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
// --resume: ein früheres Gespräch fortsetzen. "verloren" spielt eine Sitzung nach, die es nicht mehr gibt.
const resume = argv.includes("--resume") ? argv[argv.indexOf("--resume") + 1] : null;
if (resume === "verloren") {
  process.stderr.write(`No conversation found with session ID: ${resume}\n`);
  process.exit(1);
}
const session = resume ?? `fake-session-${Math.random().toString(36).slice(2, 8)}`;
const client = new Client({ name: "fake-claude", version: "1" });
await client.connect(new StreamableHTTPClientTransport(new URL(config.url), { requestInit: { headers: config.headers } }));
const tools = (await client.listTools()).tools.map((t) => t.name);
out({ type: "system", subtype: "init", session_id: session, tools: tools.map((t) => `mcp__lernbegleiter__${t}`), mcp_servers: [{ name: "lernbegleiter", status: "connected" }] });

let n = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function tool(name, input) {
  const id = `toolu_${++n}`;
  const msg = `msg_${n}`;
  out({ type: "stream_event", event: { type: "message_start", message: { id: msg } } });
  out({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id, name: `mcp__lernbegleiter__${name}`, input: {} } } });
  // In kleinen Stücken, wie Claude schreibt: der Player kann schon anfangen, bevor alles da ist.
  const json = JSON.stringify(input);
  const piece = Math.max(40, Math.ceil(json.length / 120));
  for (let i = 0; i < json.length; i += piece) {
    out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: json.slice(i, i + piece) } } });
    await wait(25);
  }
  out({ type: "assistant", message: { id: msg, content: [{ type: "tool_use", id, name: `mcp__lernbegleiter__${name}`, input }] }, session_id: session });
  const r = await client.callTool({ name, arguments: input });
  out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: r.content, is_error: r.isError === true }] }, session_id: session });
  return r;
}

async function say(text) {
  const msg = `msg_${++n}`;
  out({ type: "stream_event", event: { type: "message_start", message: { id: msg } } });
  for (const part of text.match(/.{1,12}/g)) {
    out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: part } } });
    await wait(20);
  }
  out({ type: "assistant", message: { id: msg, content: [{ type: "text", text }] }, session_id: session });
  out({ type: "result", subtype: "success", is_error: false, result: text, session_id: session });
}

const bubble = EXAMPLES.find((e) => e.key === "bubblesort");
let queue = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (line) => {
  queue = queue.then(async () => {
    const content = JSON.parse(line).message.content;
    const text = content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    if (text.includes("DATEIEN?")) {
      const kinds = content.map((b) => (b.type === "text" ? (b.text.startsWith("[Datei") ? `label:${b.text}` : "text") : `${b.type}:${b.source.media_type}:${b.source.data.length}`));
      await say(`Blöcke: ${kinds.join(" | ")}`);
      return;
    }
    if (text.includes("SITZUNG?")) {
      await say(`Sitzung ${session}, fortgesetzt: ${resume ?? "nein"}, Erinnerung: ${text.includes("[Bisheriges Gespräch") ? "ja" : "nein"}`);
      return;
    }
    if (text.includes("FEHLER-LOGIN")) {
      out({ type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login", session_id: session });
      return;
    }
    const playerId = /playerId: (\S+)/.exec(text)?.[1];
    const step = /insert_steps hinter "([^"]+)"/.exec(text)?.[1];
    if (playerId && step) {
      await tool("insert_steps", { playerId, afterStepId: step, steps: bubble.insert.steps });
      await say("Gute Frage, die Antwort läuft im Player.");
    } else {
      await tool("show_explanation", bubble.scene);
      await say("Los geht's, hör einfach zu.");
    }
  });
});
process.stdin.on("end", () => queue.then(() => process.exit(0)));
