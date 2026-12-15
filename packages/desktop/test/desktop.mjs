/**
 * Die Desktop-App im echten Electron, mit nachgestelltem Claude (kostet kein Kontingent):
 * Thema anfragen, Erklärung spielt, Nachfrage im Chat, Antwort wird eingeschoben; Fehlerfälle.
 *   node test/desktop.mjs [Ordner für Bilder] [--echt] [--thorsten]
 *   --echt      mit dem echten Claude Code (verbraucht etwas von deinem Kontingent)
 *   --thorsten  prüft zusätzlich, dass die Stimme Thorsten in der App lädt (etwa 90 MB)
 *   --programm  prüft das verpackte Programm (vorher: npm run desktop:package)
 */
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const args = process.argv.slice(2);
const shots = args.find((a) => !a.startsWith("--"));
const real = args.includes("--echt");
const thorsten = args.includes("--thorsten");
const packaged = args.includes("--programm")
  ? fileURLToPath(new URL(`../../../release/Lernbegleiter-${process.platform}-${process.arch}/Lernbegleiter${process.platform === "win32" ? ".exe" : ""}`, import.meta.url))
  : null;
// Ohne Schrägstrich am Ende: unter Windows würde er das folgende Anführungszeichen schlucken.
const appDir = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]+$/, "");
const fake = fileURLToPath(new URL("./fake-claude.mjs", import.meta.url));
setTimeout(() => {
  console.error("Abbruch: Test hängt");
  process.exit(1);
}, real ? 600_000 : 240_000).unref();

async function open(env, userData) {
  const app = await electron.launch({
    ...(packaged ? { executablePath: packaged, args: [] } : { args: [appDir] }),
    env: { ...process.env, LERNBEGLEITER_USERDATA: userData ?? (await mkdtemp(join(tmpdir(), "lb-desktop-"))), LERNBEGLEITER_MUTED: "1", ...env },
  });
  const win = await app.firstWindow();
  const errors = [];
  win.on("pageerror", (e) => errors.push(e.message));
  win.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return { app, win, errors };
}
const state = (win) => win.evaluate(() => window.player.getState());
const until = (win, f, arg, timeout = 60_000) => win.waitForFunction(f, arg, { timeout, polling: 100 });

// 1. Der ganze Ablauf.
{
  const { app, win, errors } = await open(real ? {} : { LERNBEGLEITER_CLAUDE: fake });
  await until(win, () => document.getElementById("state").dataset.state === "ready", null, 90_000);
  console.log("Claude bereit.");
  if (shots) await win.screenshot({ path: join(shots, "desktop-1-start.png") });

  const t0 = Date.now();
  await win.getByLabel("Nachricht an Claude").fill(real ? "Erklär mir in genau 4 kurzen Schritten, wie ein Regenbogen entsteht." : "Erklär mir Bubblesort");
  await win.keyboard.press("Enter");
  await until(win, () => window.player.getState().status === "playing", null, real ? 300_000 : 60_000);
  const s = await state(win);
  console.log(`Erklärung "${s.topic}" läuft nach ${Math.round((Date.now() - t0) / 1000)} s, ${s.stepCount} Schritte.`);
  if (!real) assert.ok(s.stepCount < 7, `spielt schon, während Claude noch schreibt (${s.stepCount} Schritte da)`);
  if (!real) {
    // Die endgültige Fassung kommt dazu, ohne dass die Erklärung von vorn beginnt.
    await until(win, () => window.player.getState().stepCount === 7, null, 60_000);
    const after = await state(win);
    console.log(`Endgültige Fassung übernommen: ${after.stepCount} Schritte, weiter bei ${after.currentStepId} (${after.status}).`);
    assert.equal(after.status, "playing");
  }
  await until(win, () => document.getElementById("state").dataset.state === "ready", null, 120_000);
  const chat = await win.locator("#messages").innerText();
  console.log("Chat:", chat.replace(/\n+/g, " | "));
  assert.match(chat, /Erklärung: /);
  if (shots) {
    await win.waitForTimeout(1200);
    await win.screenshot({ path: join(shots, "desktop-2-erklaerung.png") });
  }

  // Nachfrage im Chat, während der Player spricht.
  await until(win, () => window.player.getState().stepIndex >= 1, null, 60_000);
  const before = await state(win);
  const t1 = Date.now();
  await win.getByLabel("Nachricht an Claude").fill(real ? "Warte, warum ist der Regenbogen eigentlich rund?" : "Warum vergleicht man nur Nachbarn?");
  await win.keyboard.press("Enter");
  await until(win, () => window.player.getState().status !== "playing", null, 5000);
  assert.equal((await state(win)).waitingForAnswer, true, "Player wartet auf die Antwort");
  await until(win, (n) => window.player.getState().stepCount > n, before.stepCount, real ? 300_000 : 60_000);
  await until(win, () => window.player.getState().status === "playing" && window.player.getState().steps[window.player.getState().stepIndex].inserted, null, 30_000);
  const after = await state(win);
  console.log(`Antwort eingeschoben nach ${Math.round((Date.now() - t1) / 1000)} s: ${after.steps.filter((x) => x.inserted).map((x) => x.id).join(", ")} (vorher bei ${before.currentStepId})`);
  if (shots) {
    await win.waitForTimeout(1200);
    await win.screenshot({ path: join(shots, "desktop-3-nachfrage.png") });
  }

  if (!real) {
    // Anmeldefehler von Claude Code: verständliche Hilfe statt Rohtext.
    await win.getByLabel("Nachricht an Claude").fill("FEHLER-LOGIN");
    await win.keyboard.press("Enter");
    await win.getByText("Claude Code ist nicht angemeldet").waitFor();
  }

  if (thorsten) {
    const t2 = Date.now();
    await win.locator("#player >> css=select.voice").selectOption("thorsten");
    await until(win, () => window.player.element.shadowRoot.querySelector("[data-ui=loading]").hidden, null, 300_000);
    const voice = await win.locator("#player >> css=select.voice").inputValue();
    const note = await win.evaluate(() => window.player.element.shadowRoot.querySelector("[data-ui=noticeText]").textContent);
    console.log(`Thorsten in der App nach ${Math.round((Date.now() - t2) / 1000)} s: ${voice === "thorsten" ? "spricht" : `Rückfall (${note})`}`);
    assert.equal(voice, "thorsten", "In der App ist Thorsten erlaubt");
  }

  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), [], "keine Fehler im Fenster");
  await app.close();
}

// 2. Claude Code fehlt: Hilfe führt in Einstellungen > Verbindungen (Installieren, Pfad mit Dateiauswahl).
if (!real) {
  const { app, win } = await open({ LERNBEGLEITER_CLAUDE: join(tmpdir(), "gibt-es-nicht", "claude.exe") });
  await win.getByText("Claude Code fehlt").waitFor({ timeout: 20000 });
  await win.getByRole("button", { name: "Claude Code einrichten" }).click();
  const dialog = win.getByRole("dialog", { name: "Einstellungen" });
  await dialog.locator("#ccStatus").getByText("Nicht installiert").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Claude Code installieren" }).isVisible(), true);
  await dialog.getByRole("button", { name: "Pfad manuell wählen" }).click();
  assert.equal(await dialog.getByRole("button", { name: "Durchsuchen …" }).isVisible(), true, "Dateiauswahl in der App");
  if (shots) await win.screenshot({ path: join(shots, "desktop-4-fehlt.png") });
  await app.close();
}
// 3. Gespräche bleiben über einen Neustart erhalten, lassen sich wechseln, und der Lautstärkeregler wirkt.
if (!real) {
  const userData = await mkdtemp(join(tmpdir(), "lb-desktop-"));
  const env = { LERNBEGLEITER_CLAUDE: fake };
  const ready = (win) => until(win, () => document.getElementById("state").dataset.state === "ready", null, 60_000);
  const lastAnswer = (win) => win.evaluate(() => [...document.querySelectorAll("#messages .assistant")].at(-1)?.textContent ?? "");
  const ask = async (win, text, expect) => {
    const n = await win.locator("#messages .assistant").count();
    await win.getByLabel("Nachricht an Claude").fill(text);
    await win.keyboard.press("Enter");
    await until(win, ([n, expect]) => {
      const all = [...document.querySelectorAll("#messages .assistant")];
      return all.length > n && new RegExp(expect).test(all.at(-1).textContent) && document.getElementById("state").dataset.state === "ready";
    }, [n, expect.source]);
    return lastAnswer(win);
  };

  {
    const { app, win, errors } = await open(env, userData);
    await ready(win);
    await ask(win, "Erklär mir Bubblesort", /Los geht/);
    const first = await ask(win, "SITZUNG?", /Sitzung/);
    assert.match(first, /fortgesetzt: nein/);

    // Lautstärke: der Regler stellt sie stufenlos, nicht nur an/aus.
    await win.evaluate(() => {
      const slider = window.player.element.shadowRoot.querySelector("input.volume");
      slider.value = "35";
      slider.dispatchEvent(new Event("input"));
      slider.dispatchEvent(new Event("change"));
    });
    const st = await state(win);
    assert.equal(st.volume, 0.35, "Regler stellt die Lautstärke");
    assert.equal(st.muted, false);
    await win.evaluate(() => window.player.setMuted(true));
    await win.evaluate(() => window.player.setVolume(0.6));
    assert.deepEqual(await win.evaluate(() => [window.player.getState().volume, window.player.getState().muted]), [0.6, false], "Regler hochziehen schaltet den Ton wieder ein");
    assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), [], "keine Fehler im Fenster");
    await app.close();
  }
  {
    // Neustart: das Gespräch ist wieder da, Claude setzt es fort.
    const { app, win, errors } = await open(env, userData);
    await until(win, () => document.querySelectorAll("#messages .user").length === 2, null, 20_000);
    const chat = await win.locator("#messages").innerText();
    assert.match(chat, /Erklär mir Bubblesort/);
    assert.match(chat, /Erklärung: /);
    assert.equal(await win.locator("#player").isVisible(), true, "letzte Erklärung liegt im Player bereit");
    assert.equal((await state(win)).status, "ready", "spielt nach dem Neustart nicht von selbst los");
    await ready(win);
    const again = await ask(win, "SITZUNG?", /Sitzung/);
    assert.match(again, /fortgesetzt: fake-session-/, "Claude setzt das alte Gespräch fort");
    if (shots) await win.screenshot({ path: join(shots, "desktop-5-wiederhergestellt.png") });

    // Neues Gespräch, dann über den Verlauf zurück zum alten.
    await win.getByRole("button", { name: "Neues Gespräch" }).click();
    await until(win, () => document.querySelectorAll("#messages li").length === 0, null, 5000);
    await ready(win);
    await ask(win, "Erklär mir Bubblesort", /Los geht/);
    await win.getByRole("button", { name: "Verlauf" }).click();
    await until(win, () => document.querySelectorAll("#historyList li").length === 2, null, 5000);
    if (shots) await win.screenshot({ path: join(shots, "desktop-6-verlauf.png") });
    await win.locator("#historyList li:not(.current) .open").click();
    await until(win, () => document.querySelectorAll("#messages .user").length === 3, null, 5000);
    await ready(win);
    const back = await ask(win, "SITZUNG?", /Sitzung/);
    assert.match(back, /fortgesetzt: fake-session-/);

    // Löschen braucht zwei Klicks.
    await win.getByRole("button", { name: "Verlauf" }).click();
    const del = win.locator("#historyList li.current .delete");
    await del.click();
    assert.equal(await win.locator("#historyList li").count(), 2, "ein Klick löscht noch nicht");
    await del.click();
    await until(win, () => document.querySelectorAll("#historyList li").length === 1, null, 5000);
    assert.equal(await win.locator("#messages li").count(), 0, "gelöschtes offenes Gespräch ist weg");
    assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), [], "keine Fehler im Fenster");
    await app.close();
  }
  {
    // Claude Code kennt die alte Sitzung nicht mehr: es geht trotzdem weiter, mit dem Verlauf als Erinnerung.
    const dir = join(userData, "chats");
    const [file] = await readdir(dir);
    const saved = JSON.parse(await readFile(join(dir, file), "utf8"));
    saved.sessionId = "verloren";
    saved.updatedAt = Date.now();
    await writeFile(join(dir, file), JSON.stringify(saved));
    const { app, win } = await open(env, userData);
    await until(win, () => document.querySelectorAll("#messages .user").length > 0, null, 20_000);
    await ready(win);
    const lost = await ask(win, "SITZUNG?", /Sitzung/);
    assert.match(lost, /fortgesetzt: nein, Erinnerung: ja/);
    await app.close();
  }
  console.log("Gespeicherte Gespräche und Lautstärke: bestanden.");
}
console.log("Desktop-App: alles bestanden.");
