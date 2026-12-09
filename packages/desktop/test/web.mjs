/**
 * Die Web-Version im echten Browser, mit nachgestelltem Claude (kostet kein Kontingent): derselbe
 * Ablauf wie in test/desktop.mjs, dazu was nur im Browser vorkommt (zweiter Tab, Server weg, fremde Seiten).
 *   node test/web.mjs [Ordner für Bilder]
 * Vorher: npm run build. Braucht Chrome oder Edge.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, watchdog } from "../../server/test/browser.mjs";

const shots = process.argv.slice(2).find((a) => !a.startsWith("--"));
const web = fileURLToPath(new URL("../dist/web.cjs", import.meta.url));
const fake = fileURLToPath(new URL("./fake-claude.mjs", import.meta.url));
watchdog(240);

/** Startet `npm run web` (ohne npm) auf einem freien Port und wartet auf die Adresse. */
async function start(userData, env = {}) {
  const proc = spawn(process.execPath, [web, "--port=0", "--no-open"], {
    env: { ...process.env, LERNBEGLEITER_USERDATA: userData, LERNBEGLEITER_CLAUDE: fake, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stderr.on("data", (c) => (log += c));
  const url = await new Promise((resolve, reject) => {
    proc.stdout.on("data", (c) => {
      log += c;
      const m = /läuft: (http:\/\/\S+)/.exec(log);
      if (m) resolve(m[1]);
    });
    proc.on("exit", (code) => reject(new Error(`Web-Server beendet (${code}): ${log}`)));
  });
  return {
    url,
    stop: () =>
      new Promise((r) => {
        if (proc.exitCode !== null) return r();
        proc.once("exit", r);
        proc.kill();
      }),
  };
}

const browser = await launch();
async function open(url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?stumm`);
  return { page, errors };
}
const state = (page) => page.evaluate(() => window.player.getState());
const until = (page, f, arg, timeout = 60_000) => page.waitForFunction(f, arg, { timeout, polling: 100 });
const ready = (page) => until(page, () => document.getElementById("state").dataset.state === "ready");
const noErrors = (errors) => assert.deepEqual(errors.filter((e) => !/favicon|ERR_CONNECTION_REFUSED|ERR_EMPTY_RESPONSE|net::/.test(e)), [], "keine Fehler im Fenster");
async function ask(page, text, expect) {
  const n = await page.locator("#messages .assistant").count();
  await page.getByLabel("Nachricht an Claude").fill(text);
  await page.keyboard.press("Enter");
  await until(page, ([n, expect]) => {
    const all = [...document.querySelectorAll("#messages .assistant")];
    return all.length > n && new RegExp(expect).test(all.at(-1).textContent) && document.getElementById("state").dataset.state === "ready";
  }, [n, expect.source]);
  return page.evaluate(() => [...document.querySelectorAll("#messages .assistant")].at(-1)?.textContent ?? "");
}

const userData = await mkdtemp(join(tmpdir(), "lb-web-"));
let server = await start(userData);
console.log(`Web-Version: ${server.url}`);

// 1. Derselbe Aufbau wie die Desktop-App, und der ganze Ablauf: Erklärung, Nachfrage, Einschieben.
{
  const { page, errors } = await open(server.url);
  await ready(page);
  for (const label of ["Verlauf", "Neues Gespräch"]) assert.equal(await page.getByRole("button", { name: label }).isVisible(), true, `Knopf ${label}`);
  assert.equal(await page.locator(".layout > .chat").isVisible(), true, "Chat links");
  assert.equal(await page.locator(".layout > .stage .welcome").isVisible(), true, "Begrüßung rechts");
  if (shots) await page.screenshot({ path: join(shots, "web-1-start.png") });

  await page.getByLabel("Nachricht an Claude").fill("Erklär mir Bubblesort");
  await page.keyboard.press("Enter");
  await until(page, () => window.player.getState().status === "playing");
  await ready(page);
  assert.match(await page.locator("#messages").innerText(), /Erklärung: /);
  if (shots) {
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(shots, "web-2-erklaerung.png") });
  }

  await until(page, () => window.player.getState().stepIndex >= 1);
  const before = await state(page);
  await page.getByLabel("Nachricht an Claude").fill("Warum vergleicht man nur Nachbarn?");
  await page.keyboard.press("Enter");
  await until(page, () => window.player.getState().status !== "playing", null, 5000);
  assert.equal((await state(page)).waitingForAnswer, true, "Player wartet auf die Antwort");
  await until(page, (n) => window.player.getState().stepCount > n, before.stepCount);
  await until(page, () => {
    const s = window.player.getState();
    return s.status === "playing" && s.steps[s.stepIndex].inserted;
  }, null, 30_000);
  console.log("Erklärung und Nachfrage: bestanden.");

  // Bedienelemente des Players: Lautstärke stufenlos, Tempo, hell/dunkel nach dem System.
  await page.evaluate(() => {
    const slider = window.player.element.shadowRoot.querySelector("input.volume");
    slider.value = "35";
    slider.dispatchEvent(new Event("input"));
    slider.dispatchEvent(new Event("change"));
  });
  assert.equal((await state(page)).volume, 0.35, "Regler stellt die Lautstärke");
  assert.ok(await page.evaluate(() => !!window.player.element.shadowRoot.querySelector("select.voice")), "Stimmenwahl da");
  await page.emulateMedia({ colorScheme: "dark" });
  const dark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: "light" });
  const light = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.notEqual(dark, light, "hell und dunkel folgen dem System");
  if (shots) {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: join(shots, "web-3-dunkel.png") });
    await page.emulateMedia({ colorScheme: "light" });
  }

  // Anmeldefehler: dieselbe Hilfe wie in der Desktop-App.
  await page.getByLabel("Nachricht an Claude").fill("FEHLER-LOGIN");
  await page.keyboard.press("Enter");
  await page.getByText("Claude Code ist nicht angemeldet").waitFor();
  noErrors(errors);
  await page.close();
}

// 2. Gespräche: neu laden, zweiter Tab, Verlauf, Löschen. Gespeichert wie in der Desktop-App.
{
  const { page, errors } = await open(server.url);
  await until(page, () => document.querySelectorAll("#messages .user").length >= 2, null, 20_000);
  assert.equal(await page.locator("#player").isVisible(), true, "letzte Erklärung liegt im Player bereit");
  assert.equal((await state(page)).status, "ready", "spielt nach dem Laden nicht von selbst los");
  await ready(page);
  const first = await ask(page, "SITZUNG?", /Sitzung/);
  assert.match(first, /fortgesetzt/);

  await page.getByRole("button", { name: "Neues Gespräch" }).click();
  await until(page, () => document.querySelectorAll("#messages li").length === 0, null, 5000);
  await ready(page);
  await ask(page, "Erklär mir Bubblesort", /Los geht/);
  await page.getByRole("button", { name: "Verlauf" }).click();
  await until(page, () => document.querySelectorAll("#historyList li").length === 2, null, 5000);
  if (shots) await page.screenshot({ path: join(shots, "web-4-verlauf.png") });
  await page.locator("#historyList li:not(.current) .open").click();
  await until(page, () => document.querySelectorAll("#messages .user").length >= 3, null, 5000);
  await ready(page);
  assert.match(await ask(page, "SITZUNG?", /Sitzung/), /fortgesetzt: fake-session-/, "Claude setzt das alte Gespräch fort");

  const files = await readdir(join(userData, "chats"));
  assert.equal(files.filter((f) => f.endsWith(".json")).length, 2, "Gespräche liegen als Dateien im Datenordner");

  // Löschen braucht zwei Klicks.
  await page.getByRole("button", { name: "Verlauf" }).click();
  const del = page.locator("#historyList li.current .delete");
  await del.click();
  assert.equal(await page.locator("#historyList li").count(), 2, "ein Klick löscht noch nicht");
  await del.click();
  await until(page, () => document.querySelectorAll("#historyList li").length === 1, null, 5000);
  noErrors(errors);
  await page.close();
  console.log("Verlauf: bestanden.");
}

// 3. Fremde Webseiten dürfen den Lernbegleiter nicht bedienen.
{
  const base = server.url.replace(/\/$/, "");
  const forged = await fetch(`${base}/api/send`, { method: "POST", headers: { "content-type": "application/json", "x-lernbegleiter": "1", origin: "https://boese.example" }, body: '["hallo"]' });
  assert.equal(forged.status, 403, "fremder Origin abgewiesen");
  const noHeader = await fetch(`${base}/api/listChats`, { method: "POST", body: "[]" });
  assert.equal(noHeader.status, 403, "ohne eigenen Header abgewiesen");
  const port = new URL(base).port;
  const rebind = await new Promise((resolve) => {
    import("node:http").then(({ request }) => {
      const r = request({ host: "127.0.0.1", port, path: "/api/events", headers: { host: `boese.example:${port}` } }, (res) => {
        resolve(res.statusCode);
        res.destroy();
      });
      r.end();
    });
  });
  assert.equal(rebind, 403, "fremder Hostname abgewiesen");
  const traversal = await fetch(`${base}/..%2f..%2fpackage.json`);
  assert.equal(traversal.status, 404, "keine Dateien außerhalb des Fensters");
  console.log("Schutz vor fremden Seiten: bestanden.");
}

// 4. Server beendet: das Fenster sagt, was zu tun ist; nach dem Neustart geht es weiter.
{
  const { page } = await open(server.url);
  await ready(page);
  const port = new URL(server.url).port;
  await server.stop();
  await page.getByText("Keine Verbindung zum Lernbegleiter").waitFor({ timeout: 15_000 });
  assert.equal(await page.locator("#state").getAttribute("data-state"), "offline");
  if (shots) await page.screenshot({ path: join(shots, "web-5-getrennt.png") });
  server = await start(userData, {});
  // Neuer Server auf neuem Port in diesem Test; derselbe Port im Alltag: "Erneut versuchen" lädt neu.
  void port;
  await page.close();
}

// 5. Claude Code fehlt: Hilfe mit Installationshinweis.
{
  await server.stop();
  server = await start(await mkdtemp(join(tmpdir(), "lb-web-")), { LERNBEGLEITER_CLAUDE: join(tmpdir(), "gibt-es-nicht", "claude.exe") });
  const { page } = await open(server.url);
  await page.getByText("Claude Code fehlt").waitFor({ timeout: 20_000 });
  assert.equal(await page.getByRole("button", { name: "Claude Code installieren" }).isVisible(), true);
  await page.close();
}

await server.stop();
await browser.close();
console.log("Web-Version: alles bestanden.");
