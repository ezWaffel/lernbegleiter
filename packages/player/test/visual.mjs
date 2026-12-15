/**
 * Prüft im echten Browser, dass in keinem Schritt etwas überlappt oder aus dem Bild rutscht und
 * dass keine Netzwerkanfrage entsteht: für die Beispiele auf der Zeichenfläche und für Szenen im alten Format.
 *   node test/visual.mjs [Ordner für Bilder]      (vorher: npm run build)
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { EXAMPLES } from "../dist/examples.js";
import { CLASSIC_EXAMPLES } from "../dist/examples-classic.js";
import { launch, serveDemo, watchdog } from "../../server/test/browser.mjs";
import { LIST, MODULES, STRESS, TABLES } from "./scenes.mjs";

watchdog(400);
const shots = process.argv[2];
const demo = await serveDemo();

/** Läuft in der Seite: findet Überlappungen und alles, was über den Bildrand ragt. */
function inspect() {
  const shadow = window.player.element.shadowRoot;
  const svg = shadow.querySelector("[data-ui=svg]").getBoundingClientRect();
  const R = (el) => el.getBoundingClientRect();
  const texts = [...shadow.querySelectorAll(".stage svg g text")].filter((t) => t.textContent.trim() && !t.matches(".t-lang"));
  const items = texts.map((el) => ({ title: el.matches(".t-group"), name: el.textContent.slice(0, 24), r: R(el), root: el.parentNode }));
  for (const f of shadow.querySelectorAll("foreignObject math, foreignObject .formula-raw")) {
    items.push({ name: f.textContent.slice(0, 20), r: R(f), root: f.closest("g") });
  }
  const boxes = [...shadow.querySelectorAll(".box, .code-block, .formula-block, .table-block, .seq-block .actor")].map((g) => ({
    name: g.textContent.slice(0, 16),
    r: R(g.querySelector("rect")),
    root: g,
  }));
  const hit = (a, b, t = 1) => a.left < b.right - t && b.left < a.right - t && a.top < b.bottom - t && b.top < a.bottom - t;
  const out = [];
  for (const i of [...items, ...boxes]) {
    if (i.r.left < svg.left - 1 || i.r.right > svg.right + 1 || i.r.top < svg.top - 1 || i.r.bottom > svg.bottom + 1) out.push(`ragt hinaus: ${i.name}`);
  }
  items.forEach((a, n) => {
    for (const b of items.slice(n + 1)) if (hit(a.r, b.r)) out.push(`Text/Text: ${a.name} | ${b.name}`);
    for (const b of boxes) if (b.root !== a.root && hit(a.r, b.r)) out.push(`Text/Box: ${a.name} | ${b.name}`);
  });
  boxes.forEach((a, n) => boxes.slice(n + 1).forEach((b) => hit(a.r, b.r) && out.push(`Box/Box: ${a.name} | ${b.name}`)));
  for (const p of shadow.querySelectorAll(".arrow .line")) {
    const m = p.getScreenCTM();
    const len = p.getTotalLength();
    for (let d = 4; d < len - 4; d += 3) {
      const q = p.getPointAtLength(d).matrixTransform(m);
      const inside = (i) => q.x > i.r.left + 2 && q.x < i.r.right - 2 && q.y > i.r.top + 2 && q.y < i.r.bottom - 2;
      const t = items.find((i) => !i.title && inside(i)) ?? boxes.find(inside);
      if (t) {
        out.push(`Pfeil durch: ${t.name}`);
        break;
      }
    }
  }
  for (const g of shadow.querySelectorAll(".box")) {
    const r = R(g.querySelector("rect"));
    const t = R(g.querySelector("text"));
    if (t.left < r.left || t.right > r.right || t.top < r.top - 1 || t.bottom > r.bottom + 1) out.push(`Text ragt aus Box: ${g.textContent}`);
  }
  for (const g of shadow.querySelectorAll(".table-block")) {
    const r = R(g.querySelector(".frame"));
    for (const t of g.querySelectorAll("text")) {
      const b = R(t);
      if (b.left < r.left || b.right > r.right || b.top < r.top - 1 || b.bottom > r.bottom + 1) out.push(`Text ragt aus Tabelle: ${t.textContent.slice(0, 20)}`);
    }
  }
  const sizes = texts.map((t) => parseFloat(getComputedStyle(t).fontSize) * t.getScreenCTM().a);
  return { out: [...new Set(out)], smallest: sizes.length ? Math.min(...sizes) : 99, scroll: document.documentElement.scrollWidth > innerWidth };
}

/** Läuft in der Seite: dasselbe für die Zeichenfläche. */
function inspectCanvas() {
  const shadow = window.player.element.shadowRoot;
  const canvas = shadow.querySelector("[data-ui=canvas]");
  const out = [];
  if (canvas.hasAttribute("hidden")) return { out: ["Zeichenfläche ist versteckt"], smallest: 99, scroll: false, shapes: 0 };
  if (!shadow.querySelector("[data-ui=svg]").hasAttribute("hidden")) out.push("altes Bild ist zugleich sichtbar");
  const box = canvas.getBoundingClientRect();
  const R = (el) => el.getBoundingClientRect();
  const visible = (el) => {
    for (let e = el; e && e !== canvas; e = e.parentElement) if (getComputedStyle(e).opacity === "0" || getComputedStyle(e).display === "none") return false;
    return true;
  };
  const owner = (el) => el.closest(".cs")?.dataset.id ?? "?";
  const items = [...canvas.querySelectorAll("text")].filter((t) => t.textContent.trim() && visible(t)).map((el) => ({ el, name: el.textContent.slice(0, 24), r: R(el), id: owner(el) }));
  for (const f of canvas.querySelectorAll("foreignObject math, foreignObject .formula-raw")) if (visible(f)) items.push({ el: f, name: f.textContent.slice(0, 20), r: R(f), id: owner(f) });
  for (const i of items) {
    if (i.r.width === 0) continue;
    if (i.r.left < box.left - 2 || i.r.right > box.right + 2 || i.r.top < box.top - 2 || i.r.bottom > box.bottom + 2) out.push(`ragt hinaus: ${i.id} "${i.name}"`);
  }
  // Texte verschiedener Formen dürfen sich nicht überdecken (Achsenbeschriftungen untereinander zählen mit).
  const hit = (a, b, t = 2) => a.left < b.right - t && b.left < a.right - t && a.top < b.bottom - t && b.top < a.bottom - t;
  items.forEach((a, n) => {
    for (const b of items.slice(n + 1)) if ((a.id !== b.id || a.id.startsWith("ks")) && a.r.width && b.r.width && hit(a.r, b.r)) out.push(`Text/Text: ${a.id} "${a.name}" | ${b.id} "${b.name}"`);
  });
  // Formen selbst (ohne Achsen) bleiben im Bild.
  for (const g of canvas.querySelectorAll(".cs")) {
    if (!visible(g) || g.matches(".cs-axes, .cs-group")) continue;
    const r = R(g);
    if (r.width && (r.left < box.left - 4 || r.right > box.right + 4 || r.top < box.top - 4 || r.bottom > box.bottom + 4)) out.push(`Form ragt hinaus: ${g.dataset.id}`);
  }
  const texts = items.filter((i) => i.el.tagName === "text");
  const sizes = texts.map((i) => parseFloat(getComputedStyle(i.el).fontSize) * i.el.getScreenCTM().a);
  return { out: [...new Set(out)], smallest: sizes.length ? Math.min(...sizes) : 99, scroll: document.documentElement.scrollWidth > innerWidth, shapes: canvas.querySelectorAll(".cs").length };
}

const browser = await launch();
let problems = 0;
try {
  for (const [width, theme] of [[860, "light"], [432, "dark"], [400, "light"]]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme, reducedMotion: "reduce" });
    const requests = [];
    page.on("request", (r) => requests.push(r.url()));
    page.on("pageerror", (e) => {
      problems++;
      console.log("Seitenfehler:", e.message);
    });
    await page.goto(demo.url);
    await page.waitForFunction(() => window.player);
    const loaded = requests.length;
    const scenes = [
      ...EXAMPLES.map((e) => [e.key, e.scene, e.insert, true]),
      ...CLASSIC_EXAMPLES.map((e) => [`alt-${e.key}`, e.scene, e.insert, false]),
      ["stress", STRESS, null, false],
      ["liste", LIST, null, false],
      ["tabellen", TABLES, null, false],
      ["bausteine", MODULES, null, false],
    ];
    for (const [key, scene, insert, onCanvas] of scenes) {
      await page.evaluate((s) => void window.player.playScene(s), scene);
      await page.waitForTimeout(400);
      if (insert) await page.evaluate((i) => window.player.insertSteps(i.afterStepId, i.steps), insert);
      await page.waitForTimeout(300);
      const ids = await page.evaluate(() => window.player.getState().steps.map((s) => s.id));
      for (const id of ids) {
        await page.evaluate((x) => window.player.seekTo(x), id);
        await page.waitForTimeout(90);
        const r = await page.evaluate(onCanvas ? inspectCanvas : inspect);
        if (onCanvas && !r.shapes) {
          problems++;
          console.log(`${width}px ${key}/${id}: nichts gezeichnet`);
        }
        if (r.out.length || r.scroll) {
          problems++;
          console.log(`${width}px ${key}/${id}:`, r.out.join("; "), r.scroll ? "SEITLICH SCROLLBAR" : "");
        }
        if (r.smallest < 8.5) console.log(`Hinweis ${width}px ${key}/${id}: kleinste Schrift ${r.smallest.toFixed(1)}px`);
        if (shots) await page.locator("#player").screenshot({ path: join(shots, `${width}-${key}-${id}.png`) });
      }
    }
    const extra = requests.slice(loaded).filter((u) => !u.startsWith("data:"));
    if (extra.length) {
      problems++;
      console.log("Netzwerkanfragen:", extra);
    }
    await page.close();
  }
} finally {
  await browser.close();
  await demo.close();
}
assert.equal(problems, 0, `${problems} Probleme`);
console.log("Alles passt: nichts überlappt, nichts ragt hinaus, keine Netzwerkanfrage.");
