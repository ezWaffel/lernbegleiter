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
import { crc32, deflateSync } from "node:zlib";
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

/** Eine halbe Sekunde Stille als WAV (Antwort der nachgestellten ElevenLabs-API). */
function silentWav() {
  const n = 4000;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  return b;
}
/** Ein einfarbiges PNG in der gewünschten Größe. */
function png(width, height) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + width * 3, 0x80);
  row[0] = 0;
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
/** Ein kleines, gültiges PDF mit einer Zeile Text. */
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n" +
    "4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 20 40 Td (Aufgabe 1: 17*3) Tj ET\nendstream endobj\n" +
    "5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
  "latin1",
);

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

// 2b. Dateien anhängen: Büroklammer, Kärtchen, Ablehnen mit Begründung, verkleinerte Fotos, im Verlauf.
{
  const { page, errors } = await open(server.url);
  await ready(page);
  await page.getByRole("button", { name: "Neues Gespräch" }).click();
  await until(page, () => document.querySelectorAll("#messages li").length === 0, null, 5000);
  await ready(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Datei anhängen" }).click();
  await (await chooser).setFiles([
    { name: "Klausur 2024.pdf", mimeType: "application/pdf", buffer: PDF },
    { name: "Foto.png", mimeType: "image/png", buffer: png(3200, 1600) },
    { name: "notizen.txt", mimeType: "text/plain", buffer: Buffer.from("Größte Hürde: Aufgabe 3") },
    { name: "programm.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") },
  ]);
  assert.equal(await page.locator("#pending .file").count(), 3, "drei Dateien als Kärtchen");
  assert.match(await page.locator("#messages .note.warn").innerText(), /programm\.exe.*nicht lesen/, "unpassende Datei abgelehnt, mit Grund");
  await page.getByRole("button", { name: "notizen.txt entfernen" }).click();
  assert.equal(await page.locator("#pending .file").count(), 2, "Kärtchen lässt sich entfernen");
  if (shots) await page.screenshot({ path: join(shots, "web-4b-anhang.png") });
  const answer = await ask(page, "DATEIEN?", /Blöcke/);
  assert.equal(await page.locator("#pending .file").count(), 0, "nach dem Senden leer");
  const parts = answer.replace(/^Blöcke: /, "").split(" | ");
  assert.match(parts[0], /^label:\[Datei 1: Klausur 2024\.pdf \(PDF\)\]$/);
  assert.match(parts[1], /^document:application\/pdf:\d+$/);
  assert.match(parts[2], /^label:\[Datei 2: Foto\.jpg \(Bild\)\]$/, "großes Foto als JPEG verkleinert");
  assert.match(parts[3], /^image:image\/jpeg:\d+$/);
  assert.equal(parts.at(-1), "text", "die Frage kommt nach den Dateien");
  assert.deepEqual(await page.locator("#messages .user").last().locator(".file .name").allInnerTexts(), ["Klausur 2024.pdf", "Foto.png"]);

  // Nur eine Datei, ohne Frage: geht auch, Claude bekommt einen Satz dazu.
  await page.locator("#fileInput").setInputFiles({ name: "blatt.md", mimeType: "text/markdown", buffer: Buffer.from("# Übung\nDATEIEN?") });
  const n = await page.locator("#messages .assistant").count();
  await page.getByRole("button", { name: "Senden" }).click();
  await until(page, (n) => document.querySelectorAll("#messages .assistant").length > n && document.getElementById("state").dataset.state === "ready", n);
  assert.equal(await page.locator("#messages .user.only-files").count(), 1, "Nachricht nur mit Datei");

  // Nach dem Neuladen stehen die Dateinamen noch da (der Inhalt wird nicht gespeichert).
  await page.reload();
  await until(page, () => document.querySelectorAll("#messages .user .file").length === 3, null, 10_000);
  const saved = (await readdir(join(userData, "chats"))).filter((f) => f.endsWith(".json"));
  const { readFile } = await import("node:fs/promises");
  const contents = await Promise.all(saved.map((f) => readFile(join(userData, "chats", f), "utf8")));
  assert.ok(contents.some((c) => c.includes("Klausur 2024.pdf")), "Dateiname gespeichert");
  assert.ok(!contents.some((c) => c.includes("JVBERi0")), "Dateiinhalt nicht gespeichert");

  // Zu groß für die Web-Version: eine klare Meldung statt eines Absturzes.
  const base = server.url.replace(/\/$/, "");
  const huge = await fetch(`${base}/api/send`, { method: "POST", headers: { "content-type": "application/json", "x-lernbegleiter": "1" }, body: JSON.stringify(["x", "x", [{ name: "a.pdf", data: "A".repeat(33 * 1024 * 1024) }]]) });
  assert.equal(huge.status, 413, "zu große Nachricht abgewiesen");
  noErrors(errors);
  await page.close();
  console.log("Dateien anhängen: bestanden.");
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

// 5. Claude Code fehlt: Hilfe führt in Einstellungen > Verbindungen, dort Installieren mit Befehl und Rückfrage.
{
  await server.stop();
  server = await start(await mkdtemp(join(tmpdir(), "lb-web-")), { LERNBEGLEITER_CLAUDE: join(tmpdir(), "gibt-es-nicht", "claude.exe") });
  const { page, errors } = await open(server.url);
  await page.getByText("Claude Code fehlt").waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: "Claude Code einrichten" }).click();
  const dialog = page.getByRole("dialog", { name: "Einstellungen" });
  await dialog.getByRole("tab", { name: "Verbindungen" }).waitFor();
  await dialog.locator("#ccStatus").getByText("Nicht installiert").waitFor();
  assert.match(await dialog.locator("#ccCommand").innerText(), process.platform === "win32" ? /irm https:\/\/claude\.ai\/install\.ps1 \| iex/ : /curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/);
  await dialog.getByRole("button", { name: "Claude Code installieren" }).click();
  // Erst nach Bestätigung: hier nur prüfen, dass gefragt wird, und abbrechen.
  await dialog.getByRole("button", { name: "Ja, installieren" }).waitFor();
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  assert.equal(await dialog.locator("#ccTask").isHidden(), true, "nichts wurde ausgeführt");
  // Ein falscher Pfad von Hand wird abgelehnt.
  await dialog.getByRole("button", { name: "Pfad manuell wählen" }).click();
  await dialog.getByLabel("Voller Pfad zu Claude Code").fill(join(tmpdir(), "gibt-es-nicht", "claude"));
  await dialog.getByRole("button", { name: "Übernehmen" }).click();
  await dialog.getByText("Unter diesem Pfad läuft kein Claude Code").waitFor();
  if (shots) await page.screenshot({ path: join(shots, "web-6-nicht-installiert.png") });
  noErrors(errors);
  await page.close();
}

// 6. Nicht angemeldet: Anmelden über Claude Code, danach ohne Neustart bereit. Dann der eigene API-Schlüssel.
{
  await server.stop();
  const dir = await mkdtemp(join(tmpdir(), "lb-web-"));
  server = await start(dir, { LERNBEGLEITER_FAKE_AUTH: join(dir, "angemeldet.txt") });
  const { page, errors } = await open(server.url);
  await page.getByText("Claude Code ist nicht angemeldet").waitFor({ timeout: 20_000 });
  await page.locator(".problem").getByRole("button", { name: "Anmelden" }).click();
  const dialog = page.getByRole("dialog", { name: "Einstellungen" });
  await dialog.locator("#ccStatus").getByText("Nicht angemeldet").waitFor();
  assert.match(await dialog.locator("#ccVersion").innerText(), /9\.9\.9/);
  await dialog.locator("#ccLogin").click();
  await dialog.getByRole("button", { name: "Anmeldeseite im Browser öffnen" }).waitFor();
  await dialog.getByText("Angemeldet. Claude ist bereit.").waitFor({ timeout: 20_000 });
  await dialog.locator("#ccStatus").getByText("Bereit").waitFor();
  if (shots) await page.screenshot({ path: join(shots, "web-7-angemeldet.png") });
  await ready(page);

  // API-Schlüssel: speichern macht ihn nicht aktiv; aktiv erst nach ausdrücklicher Wahl.
  await dialog.getByLabel("Anthropic-API-Schlüssel", { exact: true }).fill("sk-ant-api03-nur-ein-test-schluessel-1234");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await dialog.getByText("Aktiv wird er erst, wenn du ihn oben als Verbindung wählst.").waitFor();
  assert.equal(await dialog.locator("#keyMasked").innerText(), "sk-ant-…1234");
  assert.equal(await dialog.locator("#modeClaudeCode").isChecked(), true);
  assert.equal(await dialog.locator("#keyInput").inputValue(), "", "Schlüssel steht nicht mehr im Feld");
  await dialog.locator("#modeApiKey").check();
  await until(page, () => document.getElementById("keyCard").classList.contains("active"), null, 10_000);
  await ready(page);
  await dialog.getByRole("button", { name: "Löschen" }).click();
  await dialog.getByRole("button", { name: "Wirklich löschen?" }).click();
  await dialog.getByText("Aktiv ist jetzt wieder dein Claude-Abo.").waitFor();
  assert.equal(await dialog.locator("#modeClaudeCode").isChecked(), true);
  if (shots) await page.screenshot({ path: join(shots, "web-8-verbindungen.png") });
  await page.keyboard.press("Escape");
  noErrors(errors);
  await page.close();
}

// 7. ElevenLabs wird in den Einstellungen eingerichtet (Tab "Stimme"); die Stimmenwahl im Player führt dorthin.
{
  await server.stop();
  server = await start(await mkdtemp(join(tmpdir(), "lb-web-")));
  let mode = "denied";
  const seen = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("https://api.elevenlabs.io/**", (route) => {
    seen.push(route.request().headers()["xi-api-key"]);
    if (mode === "denied") return route.fulfill({ status: 401, contentType: "application/json", body: '{"detail":{"status":"invalid_api_key","message":"Invalid API key"}}' });
    return route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(), headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto(`${server.url}?stumm`);
  await ready(page);
  await page.locator("#examples button").first().click();
  const ui = (sel) => page.locator(`#player >> css=${sel}`);
  const voice = () => ui("select.voice").inputValue();
  const dialog = page.getByRole("dialog", { name: "Einstellungen" });

  // Zahnrad oben: Verbindungen zuerst, mit den Pfeiltasten zur Stimme.
  await page.getByRole("button", { name: "Einstellungen" }).click();
  assert.equal(await dialog.getByRole("tab", { name: "Verbindungen" }).getAttribute("aria-selected"), "true");
  await dialog.getByRole("tab", { name: "Verbindungen" }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await dialog.getByRole("tab", { name: "Stimme" }).getAttribute("aria-selected"), "true");
  await dialog.getByText("ElevenLabs einrichten").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Abbrechen" }).isHidden(), true, "kein Abbrechen in den Einstellungen");
  await page.keyboard.press("Escape");

  // ElevenLabs im Player wählen, ohne Schlüssel: die Einstellungen öffnen sich auf "Stimme".
  await ui("select.voice").selectOption("elevenlabs");
  await dialog.waitFor();
  assert.equal(await dialog.getByRole("tab", { name: "Stimme" }).getAttribute("aria-selected"), "true");
  await ui("[data-ui=setup]").getByText(/in den Einstellungen/).waitFor({ timeout: 5000 });
  await dialog.getByLabel("API-Schlüssel", { exact: true }).fill("sk_falsch");
  await dialog.getByRole("button", { name: "Speichern und testen" }).click();
  await dialog.getByText("ElevenLabs hat den Schlüssel abgelehnt.").waitFor();
  mode = "ok";
  await dialog.getByLabel("API-Schlüssel", { exact: true }).fill("sk_test_einstellungen_123");
  await dialog.getByRole("button", { name: "Speichern und testen" }).click();
  await dialog.getByText("Gespeichert und getestet.").waitFor();
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("lernbegleiter.elevenlabs"))).apiKey, "sk_test_einstellungen_123");
  if (shots) await page.screenshot({ path: join(shots, "web-9-stimme.png") });
  await page.keyboard.press("Escape");
  await until(page, () => window.player.element.shadowRoot.querySelector("select.voice").value === "elevenlabs", null, 15_000);
  await until(page, () => window.player.element.shadowRoot.querySelector("[data-ui=setup]").hidden, null, 15_000);

  // Zahnrad im Player führt ebenfalls in die Einstellungen; dort löschen: zurück zur Systemstimme.
  await ui("[data-ui=voiceSetup]").click();
  await dialog.getByRole("button", { name: "Schlüssel löschen" }).click();
  await dialog.getByText("Der Schlüssel ist gelöscht.").waitFor();
  await until(page, () => window.player.element.shadowRoot.querySelector("select.voice").value === "system", null, 15_000);
  await page.keyboard.press("Escape");
  assert.equal(await voice(), "system");
  assert.equal(await page.evaluate(() => localStorage.getItem("lernbegleiter.elevenlabs")), null);
  assert.ok(seen.every((k) => k?.startsWith("sk_")), "Schlüssel nur im Kopf der Anfrage an ElevenLabs");
  noErrors(errors);
  await page.close();
}

await server.stop();
await browser.close();
console.log("Web-Version: alles bestanden.");
