/**
 * Die Stimme Thorsten im echten Browser: einmal laden (mit Fortschritt), aus IndexedDB wieder
 * laden, sprechen (stumm), Wahl merken, und Rückfall auf die Systemstimme, wenn es nicht geht.
 * Braucht Internet (beim ersten Mal etwa 90 MB).   node test/thorsten.mjs
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { serveDemo, watchdog } from "../../server/test/browser.mjs";

watchdog(900);
const demo = await serveDemo();
// Ein eigenes Profil, damit IndexedDB zwischen zwei Seitenaufrufen erhalten bleibt.
const context = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), "lb-thorsten-")), { channel: "chrome", headless: true });
const state = (page) => page.evaluate(() => window.player.getState());
const shadow = (page, sel) => page.locator(`#player >> css=${sel}`);

try {
  // 1. Erstes Laden mit Fortschrittsbalken.
  let page = await context.newPage();
  const logs = [];
  page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
  await page.goto(demo.url);
  await page.waitForFunction(() => window.player);
  const t0 = Date.now();
  await shadow(page, "select.voice").selectOption("thorsten");
  const seen = [];
  while (Date.now() - t0 < 600_000) {
    const loading = await page.evaluate(() => {
      const r = window.player.element.shadowRoot;
      const box = r.querySelector("[data-ui=loading]");
      return box.hidden ? null : { text: r.querySelector("[data-ui=loadingText]").textContent, value: r.querySelector("progress").value };
    });
    if (!loading) break;
    if (seen.at(-1)?.text !== loading.text) seen.push(loading);
    await page.waitForTimeout(500);
  }
  console.log(`Laden: ${Math.round((Date.now() - t0) / 1000)} s, Meldungen: ${seen.length}`);
  console.log("  erste:", seen[0]?.text, "| letzte:", seen.at(-1)?.text);
  const notice = await page.evaluate(() => window.player.element.shadowRoot.querySelector("[data-ui=noticeText]").textContent);
  if (notice) console.log("Hinweis:", notice);
  assert.ok(seen.some((s) => /von 6\d MB/.test(s.text)), "Fortschritt in MB sichtbar");
  assert.equal(await shadow(page, "select.voice").inputValue(), "thorsten", `Thorsten aktiv (${notice})`);
  assert.equal(await page.evaluate(() => localStorage.getItem("lernbegleiter.stimme")), "thorsten");
  const stored = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("lernbegleiter-stimmen");
        req.onsuccess = () => {
          const g = req.result.transaction("dateien").objectStore("dateien").getAllKeys();
          g.onsuccess = () => resolve(g.result);
        };
      }),
  );
  console.log("In IndexedDB:", stored);
  assert.ok(stored.includes("de_DE-thorsten-medium.onnx"));

  // 2. Sprechen: das Audio-Element spielt, die Systemstimme schweigt, Sätze folgen ohne lange Pausen.
  await page.evaluate(() => {
    window.gaps = [];
    let last = "";
    let at = performance.now();
    setInterval(() => {
      const s = window.player.getState();
      const key = `${s.currentStepId}|${s.sentence}`;
      if (key !== last) {
        window.gaps.push([key, Math.round(performance.now() - at)]);
        last = key;
        at = performance.now();
      }
    }, 20);
  });
  await shadow(page, "button.primary.big").click();
  await page.waitForFunction(() => window.player.getState().currentStepId === "s3", null, { timeout: 120_000 });
  const gaps = await page.evaluate(() => window.gaps);
  console.log("Satzwechsel (ms seit dem vorigen):", gaps.map(([k, ms]) => `${k.split("|")[0]} ${ms}`).join(", "));
  assert.equal(await page.evaluate(() => speechSynthesis.speaking), false, "Systemstimme schweigt");
  assert.equal(await shadow(page, "select.voice").inputValue(), "thorsten", "kein Rückfall beim Sprechen");
  const errors = logs.filter((l) => /error/i.test(l) && !/favicon/.test(l));
  console.log("Konsole:", logs.filter((l) => /Lernbegleiter|Worker|error/i.test(l)).slice(0, 8));
  await page.close();

  // 3. Neu öffnen: Wahl gemerkt, Modell kommt aus IndexedDB.
  page = await context.newPage();
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(demo.url);
  await page.waitForFunction(() => window.player);
  const t1 = Date.now();
  await page.waitForFunction(() => window.player.element.shadowRoot.querySelector("[data-ui=loading]").hidden, null, { timeout: 120_000 });
  console.log(`Zweites Öffnen: bereit nach ${Math.round((Date.now() - t1) / 1000)} s`);
  assert.equal(await shadow(page, "select.voice").inputValue(), "thorsten");
  assert.ok(!requests.some((u) => u.includes("huggingface") && u.endsWith(".onnx")), "Modell nicht erneut geladen");
  await page.close();

  // 4. Verbietet die Umgebung WebAssembly (wie die Sandbox laut Spezifikation): zurück zur Systemstimme.
  page = await context.newPage();
  await page.addInitScript(() => {
    // Kein Worker (wie unter einer strengen CSP) und kein WebAssembly im Hauptthread.
    window.Worker = undefined;
    const fail = () => Promise.reject(new WebAssembly.CompileError("WebAssembly ist hier gesperrt"));
    WebAssembly.instantiate = fail;
    WebAssembly.instantiateStreaming = fail;
    WebAssembly.compile = fail;
    WebAssembly.compileStreaming = fail;
  });
  await page.goto(demo.url);
  await page.waitForFunction(() => window.player);
  await page.waitForFunction(() => window.player.element.shadowRoot.querySelector("[data-ui=loading]").hidden && localStorage.getItem("lernbegleiter.stimme") === "system", null, { timeout: 120_000 });
  const text = await page.evaluate(() => window.player.element.shadowRoot.querySelector("[data-ui=noticeText]").textContent);
  console.log("Rückfall:", text);
  assert.match(text, /Systemstimme/);
  assert.equal(await shadow(page, "select.voice").inputValue(), "system");
  assert.deepEqual(errors.filter((e) => e.startsWith("pageerror")), []);
  console.log("Thorsten: alles bestanden.");
} finally {
  await context.close();
  await demo.close();
}
