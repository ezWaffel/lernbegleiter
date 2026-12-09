/** Phase 0: Darf das Widget im sandboxed iframe (fremde Herkunft, Standard-CSP) sprechen? */
import assert from "node:assert/strict";
import { startHttp } from "../dist/http.js";
import { createPhase0Server } from "../dist/phase0.js";
import { startTestHost } from "../test-host/serve.mjs";
import { launch, watchdog, widgetFrame } from "./browser.mjs";

watchdog(90);

const mcp = await startHttp(() => createPhase0Server(), { port: 0, host: "127.0.0.1" });
// Lautstärke 0: die Sprachausgabe läuft wirklich, ist beim Testen aber nicht zu hören.
const host = await startTestHost({ hostPort: 0, sandboxPort: 0, inject: "<script>window.__lernbegleiterVolume=0</script>" });
const browser = await launch();
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("Seitenfehler:", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("Konsole:", m.text()));
  await page.goto(`${host.url}?mcp=${encodeURIComponent(mcp.url)}&sandbox=${encodeURIComponent(host.sandboxUrl)}`);
  await page.waitForFunction(() => window.host);
  await page.evaluate(() => window.host.callTool("audio_check", { text: "Hallo, das ist der Ton-Test." }));
  const frame = await widgetFrame(page, "#los");
  await frame.waitForFunction(() => document.getElementById("satz").textContent.includes("Ton-Test"));
  await frame.waitForTimeout(800);
  await frame.click("#los");
  await frame.waitForFunction(() => /ENDE|FEHLER/.test(document.getElementById("protokoll").textContent), null, { timeout: 20000 });
  const text = await frame.evaluate(() => document.getElementById("protokoll").textContent);
  console.log(text);
  console.log("Herkunft Widget:", await frame.evaluate(() => origin), "| Herkunft Chat:", await page.evaluate(() => origin));
  console.log("Stimmen:", await frame.evaluate(() => speechSynthesis.getVoices().map((v) => `${v.name} (${v.lang}, ${v.localService ? "lokal" : "online"})`).join("; ")));
  assert.match(text, /START/);
  assert.match(text, /ENDE/);
  console.log("PHASE 0 BESTANDEN");
} finally {
  await browser.close();
  await host.close();
  await mcp.close();
}
