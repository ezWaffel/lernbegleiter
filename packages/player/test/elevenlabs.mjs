/**
 * ElevenLabs im echten Browser, mit nachgestellter ElevenLabs-Antwort (kostet kein Guthaben):
 * Einrichten, falscher Schlüssel, Sprechen, Guthaben weg mitten in der Erklärung, Neuladen, Löschen.
 *   node test/elevenlabs.mjs      (vorher: npm run build)
 */
import assert from "node:assert/strict";
import { launch, serveDemo, watchdog } from "../../server/test/browser.mjs";

watchdog(240);
const demo = await serveDemo();
const browser = await launch();

/** Eine halbe Sekunde Stille als WAV. */
function wav() {
  const rate = 8000;
  const n = rate / 2;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  return b;
}

const KEY = "sk_test_nur_fuer_den_test_123";
let mode = "denied";
const seen = [];

try {
  const context = await browser.newContext({ viewport: { width: 860, height: 1100 } });
  await context.route("https://api.elevenlabs.io/**", async (route) => {
    const req = route.request();
    seen.push({ url: req.url(), key: req.headers()["xi-api-key"], body: req.postData() });
    if (mode === "denied") return route.fulfill({ status: 401, contentType: "application/json", body: '{"detail":{"status":"invalid_api_key","message":"Invalid API key"}}' });
    if (mode === "quota") return route.fulfill({ status: 401, contentType: "application/json", body: '{"detail":{"status":"quota_exceeded","message":"This request exceeds your quota"}}' });
    return route.fulfill({ status: 200, contentType: "audio/wav", body: wav(), headers: { "access-control-allow-origin": "*" } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(demo.url);
  await page.waitForFunction(() => window.player);
  const ui = (sel) => page.locator(`#player >> css=${sel}`);
  const voice = () => ui("select.voice").inputValue();

  // Abbrechen: zurück zur bisherigen Stimme.
  await ui("select.voice").selectOption("elevenlabs");
  await ui(".setup-form").waitFor();
  await page.getByRole("button", { name: "Abbrechen" }).click();
  assert.equal(await voice(), "system");
  assert.equal(await ui(".setup").isHidden(), true);

  // Falscher Schlüssel: Fehler im Formular, nichts gespeichert.
  await ui("select.voice").selectOption("elevenlabs");
  await page.getByLabel("API-Schlüssel").fill("sk_falsch");
  await page.getByRole("button", { name: "Speichern und testen" }).click();
  await page.getByText("ElevenLabs hat den Schlüssel abgelehnt.").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("lernbegleiter.elevenlabs")), null);

  // Richtiger Schlüssel, eigene Qualität.
  mode = "ok";
  await page.getByLabel("API-Schlüssel").fill(KEY);
  await page.getByLabel("Qualität").selectOption("eleven_flash_v2_5");
  await page.getByRole("button", { name: "Speichern und testen" }).click();
  await page.waitForFunction(() => window.player.element.shadowRoot.querySelector("[data-ui=setup]").hidden);
  await page.waitForFunction(() => window.player.element.shadowRoot.querySelector("[data-ui=loading]").hidden);
  assert.equal(await voice(), "elevenlabs");
  assert.equal(await ui("[data-ui=voiceSetup]").isVisible(), true, "Zahnrad zum Ändern sichtbar");
  const saved = JSON.parse(await page.evaluate(() => localStorage.getItem("lernbegleiter.elevenlabs")));
  assert.equal(saved.apiKey, KEY);
  assert.equal(saved.modelId, "eleven_flash_v2_5");

  // Sprechen: über ElevenLabs, nicht über die Systemstimme.
  const before = seen.length;
  await ui("button.primary.big").click();
  await page.waitForFunction(() => window.player.getState().currentStepId === "s2", null, { timeout: 30000 });
  assert.equal(await page.evaluate(() => speechSynthesis.speaking), false);
  const spoken = seen.slice(before);
  assert.ok(spoken.length >= 2, "Sätze gehen an ElevenLabs");
  assert.ok(spoken.every((r) => r.key === KEY && !r.url.includes(KEY)), "Schlüssel nur im Kopf der Anfrage");
  assert.ok(spoken.some((r) => JSON.parse(r.body).text.startsWith("Stell dir vor")));
  assert.ok(spoken.every((r) => JSON.parse(r.body).model_id === "eleven_flash_v2_5"));
  console.log(`An ElevenLabs bis Schritt 2: ${spoken.length} Anfragen (davon vorab erzeugt: höchstens 2 im Voraus)`);

  // Guthaben weg: sofort Systemstimme, mit Grund.
  mode = "quota";
  await page.evaluate(() => window.player.seekTo("s5"));
  await page.waitForFunction(() => window.player.element.shadowRoot.querySelector("select.voice").value === "system", null, { timeout: 30000 });
  const note = await ui("[data-ui=noticeText]").innerText();
  console.log("Rückfall:", note);
  assert.match(note, /Guthaben ist aufgebraucht.*Systemstimme/);
  assert.equal((await page.evaluate(() => window.player.getState())).status, "playing", "Erklärung läuft weiter");

  // Neu laden mit gespeicherter Wahl: kein Probesatz (der würde Guthaben kosten).
  mode = "ok";
  await ui("select.voice").selectOption("elevenlabs");
  await page.waitForFunction(() => localStorage.getItem("lernbegleiter.stimme") === "elevenlabs");
  const beforeReload = seen.length;
  await page.reload();
  await page.waitForFunction(() => window.player);
  await page.waitForTimeout(1500);
  assert.equal(await voice(), "elevenlabs");
  assert.equal(seen.length, beforeReload, "keine Anfrage beim Öffnen");

  // Schlüssel löschen: zurück zur Systemstimme, nichts mehr gespeichert.
  await ui("[data-ui=voiceSetup]").click();
  await page.getByRole("button", { name: "Schlüssel löschen" }).click();
  assert.equal(await voice(), "system");
  assert.equal(await page.evaluate(() => localStorage.getItem("lernbegleiter.elevenlabs")), null);
  assert.deepEqual(errors, []);
  console.log("ElevenLabs: alles bestanden.");
} finally {
  await browser.close();
  await demo.close();
}
