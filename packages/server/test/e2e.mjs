/**
 * Die ganze Kette ohne Claude: echter MCP-Server, echter MCP-Apps-Host mit Sandbox und
 * Standard-CSP, echter Browser. Der Test spielt die Rolle von Claude.
 *   node test/e2e.mjs [Ordner für Bilder]      (vorher: npm run build)
 */
import assert from "node:assert/strict";
import { request } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { BROKEN_SCENE, EXAMPLES } from "@lernbegleiter/player/examples";
import { startHttp } from "../dist/http.js";
import { createLernbegleiterServer } from "../dist/server.js";
import { PlayerStore } from "../dist/store.js";
import { startTestHost } from "../test-host/serve.mjs";
import { launch, watchdog, widgetFrame } from "./browser.mjs";

watchdog(240);
const shots = process.argv[2];
const http = EXAMPLES.find((e) => e.key === "http");
const bubble = EXAMPLES.find((e) => e.key === "bubblesort");

let store = new PlayerStore();
let mcp = await startHttp((sid) => createLernbegleiterServer(store, sid), { port: 0, host: "127.0.0.1" });
const port = mcp.port;
const host = await startTestHost({ hostPort: 0, sandboxPort: 0, inject: "<script>window.__lernbegleiterVolume=0</script>" });
const browser = await launch();

try {
  // --- Werkzeugliste, wie Claude sie sieht ---
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url)));
  const tools = Object.fromEntries((await client.listTools()).tools.map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(tools).sort(), ["get_player_state", "insert_steps", "poll_player_commands", "report_player_state", "show_explanation"]);
  const show = tools.show_explanation;
  assert.equal(show._meta.ui.resourceUri, "ui://lernbegleiter/player.html");
  assert.equal(show.inputSchema.type, "object");
  assert.deepEqual(show.inputSchema.required, ["topic", "steps"]);
  assert.equal(show.inputSchema.properties.steps.minItems, 4);
  assert.equal(show.inputSchema.properties.steps.maxItems, 20);
  const shapes = show.inputSchema.properties.steps.items.properties.draw.items;
  assert.deepEqual((shapes.oneOf ?? shapes.anyOf).map((e) => e.properties.type.const), ["rect", "circle", "ellipse", "line", "path", "polygon", "arc", "text", "math", "icon", "code", "table", "axes", "curve", "point", "spring", "group"]);
  assert.ok(show.inputSchema.properties.steps.items.properties.animate.items.properties.do.enum.includes("along"));
  assert.ok(JSON.stringify(tools.insert_steps.inputSchema).length < 12000, "insert_steps wiederholt das Format nicht");
  for (const t of ["report_player_state", "poll_player_commands"]) assert.deepEqual(tools[t]._meta.ui.visibility, ["app"]);
  console.log("Schema show_explanation:", JSON.stringify(show.inputSchema).length, "Zeichen");
  const none = await client.callTool({ name: "get_player_state", arguments: {} });
  assert.equal(none.isError, true, "fremde Sitzung sieht keinen Player");
  const junk = await client.callTool({ name: "show_explanation", arguments: { topic: "x", steps: "kaputt" } });
  assert.equal(junk.isError, true);
  const broken = await client.callTool({ name: "show_explanation", arguments: BROKEN_SCENE });
  assert.ok(!broken.isError, "kaputte Szene wird angenommen");
  assert.match(broken.content[0].text, /hologramm/);
  await client.close();

  // --- Im Host ---
  const page = await browser.newPage({ viewport: { width: 800, height: 1100 } });
  const errors = [];
  const requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => /Content Security Policy|violates/i.test(m.text()) && errors.push(m.text()));
  page.on("request", (r) => requests.push({ url: r.url(), frame: r.frame() }));
  await page.goto(`${host.url}?mcp=${encodeURIComponent(mcp.url)}&sandbox=${encodeURIComponent(host.sandboxUrl)}&theme=dark`);
  await page.waitForFunction(() => window.host);
  const call = (name, args) => page.evaluate(([n, a]) => window.host.callTool(n, a), [name, args]);

  const shown = await call("show_explanation", http.scene);
  const playerId = shown.structuredContent.playerId;
  const frame = await widgetFrame(page, ".lb");
  assert.equal(await frame.locator(".lb").getAttribute("data-theme"), "dark", "Darstellung vom Host übernommen");
  await frame.getByRole("button", { name: "Erklärung starten" }).first().click();

  // Der Nutzer unterbricht bei s3.
  const entry = () => store.get(playerId);
  const until = async (f, what, ms = 60000) => {
    const end = Date.now() + ms;
    while (!f()) {
      if (Date.now() > end) throw new Error(`Zeit abgelaufen: ${what}; Stand ${JSON.stringify(entry()?.state)}`);
      await new Promise((r) => setTimeout(r, 40));
    }
  };
  await until(() => entry().state?.currentStepId === "s3", "Schritt s3");
  if (shots) await page.screenshot({ path: join(shots, "e2e-1-laeuft.png") });
  const t0 = Date.now();
  const st = await call("get_player_state", { playerId });
  console.log("get_player_state in", Date.now() - t0, "ms:\n" + st.content[0].text.replace(/^/gm, "   "));
  assert.equal(st.structuredContent.state.currentStepId, "s3");
  assert.equal(st.structuredContent.state.status, "paused", "Player hält für die Frage an");
  assert.ok(st.structuredContent.state.visible.some((v) => v.id === "arbeit"));
  assert.match(st.content[0].text, /Symbol zahnrad/);

  const t1 = Date.now();
  const ins = await call("insert_steps", { afterStepId: "s3", steps: http.insert.steps, playerId });
  assert.ok(!ins.isError, ins.content[0].text);
  await until(() => entry().state?.currentStepId === "q1" && entry().state.status === "playing", "q1 läuft");
  console.log("Antwort läuft nach", Date.now() - t1, "ms");
  await page.waitForTimeout(700);
  if (shots) await page.screenshot({ path: join(shots, "e2e-2-antwort.png") });
  assert.ok(entry().state.visible.some((v) => v.id === "get-text"));
  const visited = new Set();
  await until(() => {
    visited.add(entry().state.currentStepId);
    return entry().state.currentStepId === "s4";
  }, "weiter bei s4");
  assert.ok(visited.has("q1") && visited.has("q2"), "alle eingeschobenen Schritte gespielt");

  // Frage über den Knopf im Player.
  await frame.getByRole("button", { name: "Frage stellen" }).click();
  await until(() => entry().state.waitingForAnswer, "Player wartet");
  await frame.locator("textarea").fill("Was bedeutet Host?");
  await frame.getByRole("button", { name: "Frage senden" }).click();
  await until(() => entry().openQuestion === "Was bedeutet Host?", "Frage gemeldet");
  await page.waitForFunction(() => window.host.protocol.messages.length === 1);
  const protocol = await page.evaluate(() => window.host.protocol);
  assert.match(protocol.messages[0].content[0].text, /Was bedeutet Host\?/);
  assert.match(protocol.messages[0].content[0].text, new RegExp(playerId));
  assert.match(protocol.modelContext.content[0].text, /Schritt s4/);
  if (shots) await page.screenshot({ path: join(shots, "e2e-3-frage.png") });
  const st2 = await call("get_player_state", {});
  assert.match(st2.content[0].text, /Offene Frage.*Was bedeutet Host/);
  await call("insert_steps", { afterStepId: "s4", steps: [{ id: "q1", say: "Host ist der Name der Seite." }] });
  await until(() => entry().state.currentStepId === "q1-2", "zweite Antwort, umbenannt");
  const bad = await call("insert_steps", { afterStepId: "s99", steps: [{ id: "x", say: "x" }] });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /Vorhanden: s1/);

  // Zweite Erklärung: die erste verstummt.
  await frame.waitForTimeout(300);
  await call("show_explanation", bubble.scene);
  await until(() => entry().state.status !== "playing", "alter Player hält an");
  const frame2 = await widgetFrame(page, ".lb", 15000, 1);
  await frame2.getByRole("button", { name: "Erklärung starten" }).first().waitFor();

  // Das Fenster passt sich der Höhe des Players an, ohne Lücke darunter.
  await page.locator("iframe").nth(1).scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  const inner = await frame2.evaluate(() => document.querySelector("#player").getBoundingClientRect().height);
  const outer = await page.locator("iframe").nth(1).evaluate((el) => el.getBoundingClientRect().height);
  console.log("Höhe Player/Fenster:", Math.round(inner), Math.round(outer));
  const inner1 = await frame.evaluate(() => document.querySelector("#player").getBoundingClientRect().height);
  const outer1 = await page.locator("iframe").nth(0).evaluate((el) => el.getBoundingClientRect().height);
  console.log("Höhe Player/Fenster (erster):", Math.round(inner1), Math.round(outer1));
  assert.ok(Math.abs(outer - inner) < 4 && Math.abs(outer1 - inner1) < 4, "Fensterhöhe passt");

  // Widget-Verkehr: nur der Proxy selbst wurde geladen, sonst nichts.
  const fromWidget = requests.filter((r) => r.frame !== page.mainFrame() && r.frame.parentFrame() !== null && !r.url.startsWith("data:") && !r.url.startsWith("about:") && !r.url.endsWith("/sandbox.html"));
  assert.deepEqual(fromWidget.map((r) => r.url), [], "keine Netzwerkanfrage aus dem Widget");
  assert.deepEqual(errors, [], "keine Fehler, keine CSP-Verstöße");

  // Thorsten unter der CSP der Spezifikation: lädt er, oder fällt er sauber auf die Systemstimme zurück?
  const frame3 = await widgetFrame(page, ".lb", 15000, 1);
  const t2 = Date.now();
  await frame3.locator("select.voice").selectOption("thorsten");
  await frame3.waitForFunction(() => document.querySelector("#player").firstElementChild.shadowRoot.querySelector("[data-ui=loading]").hidden, null, { timeout: 300_000, polling: 250 });
  const voice = await frame3.locator("select.voice").inputValue();
  const note = await frame3.evaluate(() => document.querySelector("#player").firstElementChild.shadowRoot.querySelector("[data-ui=noticeText]").textContent);
  console.log(`Thorsten im Chat-Fenster nach ${Math.round((Date.now() - t2) / 1000)} s: ${voice === "thorsten" ? "spricht" : `Rückfall (${note})`}`);
  console.log("  CSP-Meldungen:", [...new Set(errors.map((e) => e.replace(/\s+/g, " ").slice(0, 160)))].slice(0, 4));
  assert.ok(voice === "thorsten" || /Systemstimme/.test(note), "entweder Thorsten oder ein klarer Rückfall");
  errors.length = 0;

  // ElevenLabs unter derselben CSP, mit einem echten, absichtlich falschen Schlüssel gegen den echten Dienst.
  const fakeKey = "sk_lernbegleiter_absichtlich_falsch_0815";
  await frame3.locator("select.voice").selectOption("elevenlabs");
  await frame3.getByLabel("API-Schlüssel").fill(fakeKey);
  await frame3.getByRole("button", { name: "Speichern und testen" }).click();
  await frame3.getByText(/abgelehnt|nicht erreichbar|Fehler/).waitFor({ timeout: 30000 });
  const answer = await frame3.locator(".setup .error").innerText();
  console.log("ElevenLabs im Chat-Fenster mit falschem Schlüssel:", answer);
  assert.match(answer, /Schlüssel abgelehnt/, "Anfrage kommt durch CSP und CORS bis zu ElevenLabs");
  await frame3.getByRole("button", { name: "Abbrechen" }).click();
  // Der Schlüssel darf weder beim Server noch beim Host (also bei Claude) ankommen.
  const hostSaw = JSON.stringify(await page.evaluate(() => window.host.protocol));
  const serverSaw = JSON.stringify(store.get(playerId) ?? null);
  assert.ok(!hostSaw.includes(fakeKey) && !serverSaw.includes(fakeKey), "Schlüssel bleibt im Browser");
  const toEleven = requests.filter((r) => r.url.startsWith("https://api.elevenlabs.io"));
  console.log("  Anfragen an ElevenLabs:", toEleven.length);
  assert.deepEqual(errors.filter((e) => /elevenlabs/i.test(e)), [], "keine CSP-Verstöße für ElevenLabs");
  await page.close();

  // --- Server-Neustart: ein offener Player bringt seine Szene mit, Nachfragen gehen weiter ---
  await mcp.close();
  store = new PlayerStore();
  mcp = await startHttp((sid) => createLernbegleiterServer(store, sid), { port, host: "127.0.0.1" });
  const again = new Client({ name: "test", version: "1" });
  await again.connect(new StreamableHTTPClientTransport(new URL(mcp.url)));
  const poll = (args) => again.callTool({ name: "poll_player_commands", arguments: { playerId, ...args } });
  assert.equal((await poll({ since: 5 })).structuredContent.known, false);
  assert.equal((await poll({ since: 5, scene: http.scene })).structuredContent.known, true);
  await again.callTool({ name: "insert_steps", arguments: { playerId, afterStepId: "s2", steps: http.insert.steps } });
  assert.equal((await poll({ since: 0 })).structuredContent.commands[0].steps.length, 3);
  await again.close();

  // --- Fremde Host-Namen und fremde Webseiten kommen nicht durch ---
  const raw = (headers) =>
    new Promise((resolve, reject) => {
      const req = request(mcp.url, { method: "POST", headers: { "content-type": "application/json", ...headers } }, (res) => resolve(res.resume()));
      req.on("error", reject);
      req.end("{}");
    });
  assert.equal((await raw({ host: "boese.example" })).statusCode, 403);
  assert.equal((await raw({ origin: "https://boese.example" })).headers["access-control-allow-origin"], undefined);

  // --- stdio, so wie Claude Desktop startet ---
  const stdio = new Client({ name: "test", version: "1" });
  await stdio.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../dist/main.js", import.meta.url)), "--stdio"], stderr: "ignore" }));
  assert.equal((await stdio.listTools()).tools.length, 5);
  const s1 = await stdio.callTool({ name: "show_explanation", arguments: bubble.scene });
  assert.ok(s1.structuredContent.playerId);
  const s2 = await stdio.callTool({ name: "get_player_state", arguments: {} });
  assert.match(s2.content[0].text, /noch nicht gemeldet/);
  const html = await stdio.readResource({ uri: "ui://lernbegleiter/player.html" });
  assert.equal(html.contents[0].mimeType, "text/html;profile=mcp-app");
  console.log("Widget:", Math.round(html.contents[0].text.length / 1024), "KB");
  await stdio.close();
  console.log("Ende zu Ende: alles bestanden.");
} finally {
  await browser.close();
  await host.close();
  await mcp.close();
}
