/**
 * Spielt den Player im echten Browser mit der echten Stimme (Lautstärke 0) durch:
 * Start, Pause, Tasten, Unterbrechen, Weitermachen, kaputte Szene, ohne Sprachausgabe.
 *   node test/behavior.mjs      (vorher: npm run build)
 */
import assert from "node:assert/strict";
import { launch, serveDemo, watchdog } from "../../server/test/browser.mjs";

watchdog(240);
const demo = await serveDemo();
const browser = await launch();

const open = async (init) => {
  const page = await browser.newPage({ viewport: { width: 860, height: 1000 } });
  const log = { warnings: [], errors: [] };
  page.on("console", (m) => m.type() === "warning" && log.warnings.push(m.text()));
  page.on("pageerror", (e) => log.errors.push(e.message));
  if (init) await page.addInitScript(init);
  await page.goto(demo.url);
  await page.waitForFunction(() => window.player);
  await page.waitForTimeout(500);
  return { page, log };
};
const state = (page) => page.evaluate(() => window.player.getState());
const until = (page, f, arg) => page.waitForFunction(f, arg, { timeout: 60000, polling: 50 });
const short = (id, extra = {}) => ({ id, say: `Schritt ${id}.`, ...extra });
const scene = {
  topic: "Test",
  steps: [
    short("s1", { show: [{ type: "box", id: "a", label: "A" }] }),
    { id: "s2", say: "Erster Satz dieses Schritts. Zweiter Satz dieses Schritts.", show: [{ type: "box", id: "b", label: "B" }] },
    short("s3", { show: [{ type: "arrow", id: "p", from: "a", to: "b" }] }),
    short("s4", { hide: ["p"] }),
  ],
};

try {
  {
    const { page, log } = await open();
    await page.evaluate((s) => void window.player.playScene(s), scene);
    await page.waitForTimeout(800);
    assert.equal((await state(page)).status, "ready", "kein Autoplay");
    await page.getByRole("button", { name: "Erklärung starten" }).first().click();
    assert.equal((await state(page)).status, "playing");
    const speaking = await page.evaluate(() => new Promise((r) => setTimeout(() => r(speechSynthesis.speaking), 700)));
    assert.equal(speaking, true, "spricht wirklich");

    // Im ersten Satz von s2 unterbrechen: Antwort, dann den Rest von s2, dann s3.
    await until(page, () => window.player.getState().currentStepId === "s2");
    await page.keyboard.press("Space");
    assert.equal((await state(page)).status, "paused", "Leertaste hält an");
    assert.equal((await state(page)).sentence, "Erster Satz dieses Schritts.");
    await page.evaluate(() => {
      window.trace = [];
      let last = "";
      setInterval(() => {
        const s = window.player.getState();
        const now = `${s.currentStepId}|${s.sentence}|${s.status}`;
        if (now !== last) window.trace.push((last = now));
      }, 15);
    });
    await page.evaluate(() => window.player.insertSteps("s2", [
      { id: "q1", say: "Antwort eins.", show: [{ type: "label", id: "l", text: "Hinweis", near: "a" }] },
      { id: "q2", say: "Antwort zwei.", hide: ["l"] },
    ]));
    await until(page, () => window.player.getState().currentStepId === "q1");
    assert.equal((await state(page)).status, "playing", "Antwort läuft von selbst los");
    assert.ok((await state(page)).visible.some((v) => v.id === "l"));
    await until(page, () => window.player.getState().status === "ended");
    const order = (await page.evaluate(() => window.trace)).map((t) => t.split("|").slice(0, 2).join(": "));
    const clean = order.filter((t, i) => t !== order[i - 1]);
    console.log("Ablauf:", clean.join(" > "));
    const at = (needle) => clean.findIndex((t) => t.includes(needle));
    assert.ok(at("q1: Antwort eins") < at("q2: Antwort zwei"));
    assert.ok(at("q2: Antwort zwei") < clean.findLastIndex((t) => t.includes("Erster Satz")), "der unterbrochene Satz wird nachgeholt");
    assert.ok(clean.findLastIndex((t) => t.includes("Zweiter Satz")) < at("s3: "), "danach geht es normal weiter");
    assert.equal((await state(page)).steps.filter((s) => s.inserted).length, 2);

    // Nach dem Ende: Frage zu einem frühen Schritt, danach ist wieder Schluss.
    await page.evaluate(() => void window.player.insertSteps("s1", [{ id: "r1", say: "Nachtrag." }]));
    await until(page, () => window.player.getState().currentStepId === "r1");
    await until(page, () => window.player.getState().status === "ended" && window.player.getState().currentStepId === "s4");

    // Tasten, Tempo, Ton, Sprungmarken.
    await page.keyboard.press("ArrowLeft");
    assert.equal((await state(page)).currentStepId, "s3");
    await page.keyboard.press("ArrowRight");
    assert.equal((await state(page)).currentStepId, "s4");
    await page.getByRole("button", { name: /^Tempo/ }).click();
    assert.equal((await state(page)).rate, 1.5);
    await page.getByRole("button", { name: "Ton ausschalten" }).click();
    assert.equal((await state(page)).muted, true);
    await page.getByRole("button", { name: /^Schritt 2 von/ }).click();
    assert.equal((await state(page)).stepIndex, 1);
    assert.deepEqual(log.errors, []);

    // Frage über den Knopf (die Testseite antwortet mit Beispiel-Schritten).
    await page.evaluate(() => window.player.seekTo("s1"));
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: "Frage stellen" }).click();
    assert.equal((await state(page)).waitingForAnswer, true);
    assert.equal((await state(page)).status, "paused");
    await page.keyboard.type("Was heißt das?   ");
    assert.equal((await state(page)).status, "paused", "Leertaste im Textfeld startet nichts");
    await page.keyboard.press("Enter");
    await until(page, () => window.player.getState().steps[1].inserted && window.player.getState().stepIndex === 1);
    assert.equal((await state(page)).status, "playing");
    await page.close();
  }
  {
    // Frage zu einem früheren Schritt, während ein späterer läuft: danach zurück.
    const { page } = await open();
    await page.evaluate((s) => void window.player.playScene(s), scene);
    await page.getByRole("button", { name: "Ton ausschalten" }).click();
    await page.getByRole("button", { name: "Erklärung starten" }).first().click();
    await page.evaluate(() => window.player.seekTo("s3"));
    await page.evaluate(() => void window.player.insertSteps("s1", [{ id: "q", say: "Antwort." }]));
    await until(page, () => window.player.getState().currentStepId === "q");
    await until(page, () => window.player.getState().currentStepId !== "q");
    assert.equal((await state(page)).currentStepId, "s3");
    await page.close();
  }
  {
    const { page, log } = await open();
    await page.getByRole("button", { name: "Kaputte Szene" }).click();
    await page.evaluate(() => window.player.setMuted(true));
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "Erklärung starten" }).first().click();
    for (const { id } of (await state(page)).steps) {
      await page.evaluate((x) => window.player.seekTo(x), id);
      await page.waitForTimeout(500);
    }
    assert.deepEqual(log.errors, [], "kaputte Szene wirft nichts");
    assert.ok(log.warnings.some((w) => w.includes("hologramm")));
    assert.ok(log.warnings.some((w) => w.includes("nirgendwo")));
    await page.evaluate(() => void window.player.playScene({ unsinn: true }));
    assert.equal((await state(page)).status, "empty");
    await page.close();
  }
  {
    // Ganz ohne Sprachausgabe: läuft stumm weiter und sagt es einmal.
    const { page, log } = await open("delete window.speechSynthesis; Object.defineProperty(window,'SpeechSynthesisUtterance',{value:undefined})");
    await page.evaluate((s) => void window.player.playScene(s), scene);
    await page.getByRole("button", { name: "Erklärung starten" }).first().click();
    await until(page, () => window.player.getState().currentStepId === "s3");
    assert.match(await page.getByRole("status").first().innerText(), /stumm/);
    assert.deepEqual(log.errors, []);
    await page.close();
  }
  console.log("Player-Verhalten: alles bestanden.");
} finally {
  await browser.close();
  await demo.close();
}
