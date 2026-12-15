/**
 * Zeichnet die Zeichenfläche (siehe canvas.ts) als SVG und spielt ihre Bewegungen ab.
 *
 * Prinzip: Es gibt einen "lebenden" Zustand (eine Form je ID). Bewegungen ändern nur diesen Zustand,
 * gezeichnet wird danach in einem Durchgang. So bleiben Linien an bewegten Formen hängen, Gruppen
 * nehmen ihre Kinder mit und alles passt zusammen, egal wie viele Bewegungen gleichzeitig laufen.
 */
import { gsap } from "gsap";
import {
  axesMap, bendControl, bounds, center, centerAt, compiled, displayText, formatValue, fromWorld, pointXy, toCanvas, toWorld,
  CANVAS_W, INNER_TEXT_SIZE, LINE_TEXT_SIZE, TEXT_SIZE,
  type AxesShape, type Box, type CanvasFrame, type ColorName, type Ease, type End, type GroupShape, type LabelPos, type Lookup,
  type Motion, type Shape, type Xy,
} from "./canvas.js";
import { ICON_SHAPES } from "./icons.js";
import { formulaNode } from "./renderer.js";

const NS = "http://www.w3.org/2000/svg";
export const CANVAS_FONT = `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
const MONO = `ui-monospace, "Cascadia Code", "SF Mono", Consolas, monospace`;

type Palette = Record<ColorName | "stage", string>;

const LIGHT: Palette = {
  ink: "#1b2530", gray: "#6b7782", blue: "#2563c9", green: "#1d8a4b", red: "#cf3a3a", orange: "#d4700f", yellow: "#c29200",
  purple: "#7a4bd0", teal: "#0a8a9e", pink: "#cc3d86", accent: "#0b6e66", paper: "#ffffff", stage: "#f5f7f8",
};
const DARK: Palette = {
  ink: "#e8edf0", gray: "#9aa6b0", blue: "#6ea8ff", green: "#5cd08c", red: "#ff7d7d", orange: "#ffa25a", yellow: "#f0cd55",
  purple: "#b89cff", teal: "#58d0e0", pink: "#ff88c2", accent: "#63c7bb", paper: "#262e35", stage: "#1c2227",
};

const EASE: Record<Ease, string> = {
  smooth: "power2.inOut", linear: "none", in: "power2.in", out: "power2.out", sine: "sine.inOut",
  bounce: "bounce.out", elastic: "elastic.out(1, 0.45)", back: "back.out(1.7)",
};

const ENTER_TIME = 0.5;
const MORPH_TIME = 0.7;
const FADE_OUT = 0.3;
const LINE_LIKE = new Set(["line", "path", "arc", "curve", "spring"]);
const CLOSED = new Set(["rect", "circle", "ellipse", "polygon"]);

// ---------------------------------------------------------------- Farben

function rgb(hex: string): [number, number, number] {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#808080";
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function hex(c: [number, number, number]): string {
  return `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** Mischt zwei Farben: t = 0 ergibt a, t = 1 ergibt b. */
export function mix(a: string, b: string, t: number): string {
  const p = rgb(a);
  const q = rgb(b);
  const k = Math.min(1, Math.max(0, t));
  return hex([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]);
}

function luminance(c: string): number {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// ---------------------------------------------------------------- Werte überblenden

const DEFAULTS: Record<string, number> = { rotate: 0, scale: 1, opacity: 1, drawn: 1, bend: 0, value: 0 };

const isXy = (v: unknown): v is Xy => Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number";
const isPts = (v: unknown): v is Xy[] => Array.isArray(v) && v.length > 0 && v.every(isXy);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function resample(pts: Xy[], n: number): Xy[] {
  if (pts.length === n) return pts;
  if (pts.length === 1) return Array.from({ length: n }, () => pts[0]!);
  const out: Xy[] = [];
  for (let i = 0; i < n; i++) {
    const f = (i / (n - 1)) * (pts.length - 1);
    const k = Math.min(pts.length - 2, Math.floor(f));
    const t = f - k;
    out.push([lerp(pts[k]![0], pts[k + 1]![0], t), lerp(pts[k]![1], pts[k + 1]![1], t)]);
  }
  return out;
}

/** Ein Wert zwischen a und b. Was sich nicht stufenlos ändern kann, springt in der Mitte. */
function blend(key: string, a: unknown, b: unknown, t: number, color: (v: unknown) => string): unknown {
  if (key === "color") return mix(color(a), color(b), t);
  if (a === undefined && key in DEFAULTS) a = DEFAULTS[key];
  if (typeof a === "number" && typeof b === "number") {
    const v = lerp(a, b, t);
    return key === "value" && Number.isInteger(a) && Number.isInteger(b) ? Math.round(v) : v;
  }
  if (isXy(a) && isXy(b)) return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  if (isPts(a) && isPts(b)) {
    const n = Math.max(a.length, b.length);
    const p = resample(a, n);
    const q = resample(b, n);
    const mid = p.map((u, i) => [lerp(u[0], q[i]![0], t), lerp(u[1], q[i]![1], t)] as Xy);
    // Am Ende genau die Zielpunkte (auch ihre Anzahl).
    return t >= 1 ? b : mid;
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const out: Record<string, unknown> = { ...(b as Record<string, unknown>) };
    for (const [k, v] of Object.entries(b as Record<string, unknown>)) {
      const u = (a as Record<string, unknown>)[k];
      if (typeof u === "number" && typeof v === "number") out[k] = lerp(u, v, t);
    }
    return out;
  }
  return t < 0.5 ? a : b;
}

// ---------------------------------------------------------------- Text messen

let measureCtx: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();

function textWidth(text: string, size: number, bold = false, mono = false): number {
  const key = `${size}|${bold ? 1 : 0}|${mono ? 1 : 0}|${text}`;
  const hit = widths.get(key);
  if (hit !== undefined) return hit;
  if (measureCtx === undefined) measureCtx = document.createElement("canvas").getContext("2d");
  let w: number;
  if (measureCtx) {
    measureCtx.font = `${bold ? 650 : 400} ${size}px ${mono ? MONO : CANVAS_FONT}`;
    w = measureCtx.measureText(text).width;
  } else w = text.length * size * (mono ? 0.61 : bold ? 0.6 : 0.56);
  if (widths.size > 4000) widths.clear();
  widths.set(key, w);
  return w;
}

/** Bricht Text auf eine Breite um (an Leerzeichen, zur Not mitten im Wort). */
function wrap(text: string, size: number, bold: boolean, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= maxW || !line) {
        line = next;
      } else {
        out.push(line);
        line = word;
      }
      // Ein einzelnes Wort ist zu breit: hart umbrechen.
      while (textWidth(line, size, bold) > maxW && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && textWidth(line.slice(0, cut), size, bold) > maxW) cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    out.push(line);
  }
  return out;
}

/** Text so groß wie möglich (höchstens `size`, mindestens 11) in einen Kasten. */
function fit(text: string, size: number, bold: boolean, w: number, h: number): { lines: string[]; size: number } {
  for (let s = size; s >= 11; s -= 1) {
    const lines = wrap(text, s, bold, Math.max(10, w));
    if (lines.length * s * 1.2 <= h + 1 && lines.every((l) => textWidth(l, s, bold) <= w + 1)) return { lines, size: s };
  }
  return { lines: wrap(text, 11, bold, Math.max(10, w)), size: 11 };
}

// ---------------------------------------------------------------- DOM-Helfer

function el<K extends keyof SVGElementTagNameMap>(tag: K, parent: Element, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.append(e);
  return e;
}

function set(e: Element, attrs: Record<string, string | number | null>): void {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null) e.removeAttribute(k);
    else {
      const s = typeof v === "number" ? (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "0") : v;
      if (e.getAttribute(k) !== s) e.setAttribute(k, s);
    }
  }
}

/** Setzt Zeilen in ein text-Element, vertikal um `cy` zentriert. */
function setLines(t: SVGTextElement, lines: string[], x: number, cy: number, size: number, lineHeight = 1.2): void {
  const key = lines.join("\n");
  if (t.dataset.lines !== key) {
    t.dataset.lines = key;
    t.replaceChildren(...lines.map((l) => {
      const span = document.createElementNS(NS, "tspan");
      span.textContent = l;
      return span;
    }));
  }
  const lh = size * lineHeight;
  const top = cy - ((lines.length - 1) * lh) / 2 + size * 0.35;
  [...t.children].forEach((span, i) => set(span, { x, y: top + i * lh }));
  set(t, { "font-size": size });
}

const f1 = (v: number) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : 0);
const pt = (p: Xy) => `${f1(p[0])},${f1(p[1])}`;

function polyline(pts: Xy[], closed = false): string {
  if (!pts.length) return "";
  return `M${pts.map(pt).join("L")}${closed ? "Z" : ""}`;
}

/** Weicher Linienzug durch alle Punkte (Catmull-Rom als Bézier). */
function smoothPath(pts: Xy[], closed: boolean): string {
  if (pts.length < 3) return polyline(pts, closed);
  const p = closed ? [pts.at(-1)!, ...pts, pts[0]!, pts[1]!] : [pts[0]!, ...pts, pts.at(-1)!];
  let d = `M${pt(p[1]!)}`;
  const last = closed ? p.length - 2 : p.length - 2;
  for (let i = 1; i < last; i++) {
    const [a, b, c, e] = [p[i - 1]!, p[i]!, p[i + 1]!, p[i + 2]!];
    const c1: Xy = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const c2: Xy = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    d += `C${pt(c1)} ${pt(c2)} ${pt(c)}`;
  }
  return closed ? `${d}Z` : d;
}

/** Pfeilspitze an `tip`, die aus Richtung `from` kommt. */
function headPath(tip: Xy, from: Xy, size: number): string {
  const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const wing = (s: number): Xy => [tip[0] - size * Math.cos(a + s * 0.42), tip[1] - size * Math.sin(a + s * 0.42)];
  const back: Xy = [tip[0] - size * 0.72 * Math.cos(a), tip[1] - size * 0.72 * Math.sin(a)];
  return `M${pt(tip)}L${pt(wing(1))}L${pt(back)}L${pt(wing(-1))}Z`;
}

/** Ein Stück weiter weg von b in Richtung a (für Pfeilspitzen). */
function pullBack(b: Xy, a: Xy, by: number): Xy {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const k = Math.min(by, d * 0.45);
  return [b[0] - ((b[0] - a[0]) / d) * k, b[1] - ((b[1] - a[1]) / d) * k];
}

/** "Schöne" Teilstriche für eine Achse. */
function ticks(lo: number, hi: number, maxCount: number): number[] {
  const span = hi - lo;
  if (!(span > 0) || !Number.isFinite(span)) return [];
  const raw = span / Math.max(1, maxCount);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9 && out.length < 60; v += step) out.push(Math.round(v / step) * step);
  return out;
}

const KEYWORDS = new Set([
  "def", "return", "if", "elif", "else", "for", "while", "in", "and", "or", "not", "import", "from", "class", "function", "const", "let", "var",
  "new", "true", "false", "True", "False", "None", "null", "public", "private", "static", "void", "int", "float", "double", "boolean", "bool",
  "string", "char", "struct", "break", "continue", "switch", "case", "try", "catch", "except", "finally", "with", "as", "lambda", "yield",
  "async", "await", "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE", "JOIN", "ON", "GROUP", "BY", "ORDER", "end", "then", "do",
]);

/** Zerlegt eine Codezeile grob in Wörter, Zahlen, Texte und Kommentare. */
function tokens(line: string): { text: string; kind: "plain" | "kw" | "num" | "str" | "com" }[] {
  const out: { text: string; kind: "plain" | "kw" | "num" | "str" | "com" }[] = [];
  const re = /(#.*$|\/\/.*$|--\s.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)|(\s+|.)/g;
  for (const m of line.matchAll(re)) {
    if (m[1]) out.push({ text: m[1], kind: "com" });
    else if (m[2]) out.push({ text: m[2], kind: "str" });
    else if (m[3]) out.push({ text: m[3], kind: "num" });
    else if (m[4]) out.push({ text: m[4], kind: KEYWORDS.has(m[4]) ? "kw" : "plain" });
    else out.push({ text: m[0], kind: "plain" });
  }
  return out;
}

// ---------------------------------------------------------------- Knoten

interface Node {
  id: string;
  type: Shape["type"];
  /** Eigene Lage (Drehung, Maßstab bzw. die Lage einer Gruppe). */
  root: SVGGElement;
  /** Auftritt, Pulsieren, Wackeln und Deckkraft. */
  fx: SVGGElement;
  /** Inhalt; bei Gruppen kommen hier die Kinder hinein. */
  body: SVGGElement;
  parts: Record<string, SVGElement>;
  enterOpacity: number;
  enterScale: number;
  enterRise: number;
  enterDraw: number;
  pulse: number;
  shake: number;
  /** Merkt sich, was schon gebaut ist (Formel, Tabelle, Code ...). */
  key: string;
}

interface Style {
  line: string;
  fill: string;
  width: number;
  text: string;
  dash: string | null;
  neutral: boolean;
}

interface Running {
  motion: Motion;
  tween: gsap.core.Animation;
  fields: string[];
  base: Record<string, unknown>;
  otherBase?: Record<string, unknown>;
}

export class CanvasRenderer {
  readonly #svg: SVGSVGElement;
  readonly #layer: SVGGElement;
  #palette: Palette = LIGHT;
  #live = new Map<string, Shape>();
  #list: Shape[] = [];
  #nodes = new Map<string, Node>();
  #highlight = new Set<string>();
  /** Zeitleisten des aktuellen Schritts, je Satz. */
  #groups = new Map<number, { tl: gsap.core.Timeline; started: boolean }>();
  #loops = new Map<string, Running>();
  #extra = new Set<gsap.core.Animation>();
  #paused = false;
  #rate = 1;
  #dirty = false;
  readonly #tick = () => {
    if (this.#dirty) this.#render();
  };
  readonly get: Lookup = (id) => this.#live.get(id);

  constructor(svgRoot: SVGSVGElement) {
    this.#svg = svgRoot;
    this.#svg.classList.add("cv");
    this.#svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    this.#layer = el("g", this.#svg, { class: "cv-layer" });
    gsap.ticker.add(this.#tick);
  }

  static get reducedMotion(): boolean {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  setDark(dark: boolean): void {
    const next = dark ? DARK : LIGHT;
    if (next === this.#palette) return;
    this.#palette = next;
    this.#render();
  }

  setView(box: Box): void {
    this.#svg.setAttribute("viewBox", `${f1(box.x)} ${f1(box.y)} ${f1(box.w)} ${f1(box.h)}`);
  }

  setRate(rate: number): void {
    this.#rate = rate;
    for (const g of this.#groups.values()) g.tl.timeScale(rate);
    for (const r of this.#loops.values()) r.tween.timeScale(rate);
    for (const a of this.#extra) a.timeScale(rate);
  }

  /** Alle Formen, die gerade im Bild sind (für Beschreibungen). */
  shapes(): Shape[] {
    return this.#list.map((s) => this.#live.get(s.id) ?? s);
  }

  /**
   * Zeigt einen Schritt. `play`: vom Anfangszustand aus mit Auftritten und Bewegungen (Sätze ab 2 warten
   * auf `cue`). Sonst sofort der Endzustand, ohne Bewegung.
   */
  show(frame: CanvasFrame, play: boolean): void {
    this.#killStep();
    const animate = play && !CanvasRenderer.reducedMotion;
    if (play) this.#paused = false;
    const target = animate ? frame.start : frame.end;
    const keep = new Set(animate ? frame.loops.map((l) => l.key) : []);
    for (const [key, run] of this.#loops) {
      if (!keep.has(key)) {
        run.tween.kill();
        this.#loops.delete(key);
      }
    }
    const next = new Map(target.map((s) => [s.id, structuredClone(s)]));
    // Felder, die eine weiterlaufende Schleife bewegt, nicht zurücksetzen (sonst ruckelt es).
    for (const run of this.#loops.values()) {
      for (const id of [run.motion.target, run.motion.other].filter((x): x is string => !!x)) {
        const now = this.#live.get(id) as Record<string, unknown> | undefined;
        const n = next.get(id) as Record<string, unknown> | undefined;
        if (now && n) for (const f of run.fields) if (f in now) n[f] = structuredClone(now[f]);
      }
    }
    for (const [id, node] of this.#nodes) {
      const s = next.get(id);
      if (!s || s.type !== node.type) {
        this.#nodes.delete(id);
        this.#dropNode(node, animate);
      }
    }
    this.#live = next;
    this.#list = target;
    this.#syncDom();
    const wasHighlighted = this.#highlight;
    this.#highlight = new Set(frame.highlight);

    if (animate) this.#schedule(frame, wasHighlighted);
    else for (const node of this.#nodes.values()) this.#resetFx(node);
    this.#render();
  }

  /** Satz `n` (ab 1) beginnt: alles, was darauf wartet, startet jetzt (auch frühere, falls verpasst). */
  cue(n: number): void {
    for (const [k, g] of [...this.#groups].sort((a, b) => a[0] - b[0])) {
      if (k > n || g.started) continue;
      g.started = true;
      g.tl.timeScale(this.#rate);
      if (this.#paused) g.tl.pause();
      else g.tl.play();
    }
  }

  cueAll(): void {
    this.cue(Number.MAX_SAFE_INTEGER);
  }

  /** Sekunden, bis alle Bewegungen des Schritts fertig sind (Schleifen zählen nicht). */
  remaining(): number {
    let most = 0;
    for (const g of this.#groups.values()) {
      const left = g.started ? g.tl.duration() - g.tl.time() : g.tl.duration();
      most = Math.max(most, left / this.#rate);
    }
    return Math.max(0, most);
  }

  pause(): void {
    this.#paused = true;
    for (const g of this.#groups.values()) if (g.started) g.tl.pause();
    for (const r of this.#loops.values()) r.tween.pause();
    for (const a of this.#extra) a.pause();
  }

  resume(): void {
    this.#paused = false;
    for (const g of this.#groups.values()) if (g.started) g.tl.resume();
    for (const r of this.#loops.values()) r.tween.resume();
    for (const a of this.#extra) a.resume();
  }

  clear(): void {
    this.#killStep();
    for (const r of this.#loops.values()) r.tween.kill();
    this.#loops.clear();
    for (const a of this.#extra) a.kill();
    this.#extra.clear();
    this.#layer.replaceChildren();
    this.#nodes.clear();
    this.#live.clear();
    this.#list = [];
    this.#highlight.clear();
    this.#paused = false;
  }

  destroy(): void {
    this.clear();
    gsap.ticker.remove(this.#tick);
  }

  // ---------------------------------------------------------------- Ablauf

  #killStep(): void {
    for (const g of this.#groups.values()) g.tl.kill();
    this.#groups.clear();
  }

  #group(sentence: number): gsap.core.Timeline {
    let g = this.#groups.get(sentence);
    if (!g) {
      g = { tl: gsap.timeline({ paused: true }), started: false };
      this.#groups.set(sentence, g);
    }
    return g.tl;
  }

  #schedule(frame: CanvasFrame, wasHighlighted: Set<string>): void {
    const entering = new Set(frame.entering);
    // Kinder einer neuen Gruppe treten mit ihr auf.
    const own = frame.start.filter((s) => entering.has(s.id) && !(s.parent && entering.has(s.parent)));
    for (const node of this.#nodes.values()) this.#resetFx(node);
    for (const s of own) {
      const node = this.#nodes.get(s.id);
      if (node) this.#hideForEntry(node, s);
    }

    // Auftritte und Verwandlungen, je Satz.
    const blockEnd = new Map<number, number>();
    const bySentence = new Map<number, Shape[]>();
    for (const s of own) {
      const k = s.sentence ?? 1;
      if (s.at !== undefined) {
        this.#enter(s, this.#group(k), s.at);
        continue;
      }
      bySentence.set(k, [...(bySentence.get(k) ?? []), s]);
    }
    for (const [k, list] of bySentence) {
      const step = Math.min(0.12, 1.1 / Math.max(1, list.length));
      list.forEach((s, i) => this.#enter(s, this.#group(k), i * step));
      blockEnd.set(k, (list.length - 1) * step + ENTER_TIME);
    }
    for (const [id, before] of frame.before) {
      const s = frame.start.find((x) => x.id === id);
      if (!s) continue;
      const k = s.sentence ?? 1;
      this.#morph(id, before, s, this.#group(k), s.at ?? 0);
      if (s.at === undefined) blockEnd.set(k, Math.max(blockEnd.get(k) ?? 0, MORPH_TIME));
    }
    // Weiterlaufende Schleifen, die (z. B. nach einem Sprung) noch nicht laufen.
    for (const m of frame.loops) if (!this.#loops.has(m.key)) this.#startLoop(m);
    // Bewegungen: ab dem Moment, in dem die Formen ihres Satzes da sind.
    for (const m of frame.motions) {
      const tl = this.#group(m.sentence);
      const at = (blockEnd.get(m.sentence) ?? 0) + m.at;
      if (m.loop) tl.call(() => this.#startLoop(m), undefined, at);
      else tl.call(() => this.#startMotion(m, tl), undefined, at);
    }
    // Neu hervorgehoben: einmal kurz pulsieren.
    for (const id of frame.highlight) {
      if (wasHighlighted.has(id) || entering.has(id)) continue;
      const node = this.#nodes.get(id);
      if (node) this.#group(1).to(node, { pulse: 1.08, duration: 0.25, yoyo: true, repeat: 1, ease: "sine.inOut", onUpdate: this.#mark }, 0);
    }
    this.#group(1);
    this.cue(1);
  }

  readonly #mark = () => {
    this.#dirty = true;
  };

  #resetFx(node: Node): void {
    node.enterOpacity = 1;
    node.enterScale = 1;
    node.enterRise = 0;
    node.enterDraw = 1;
    node.pulse = 1;
    node.shake = 0;
  }

  #enterKind(s: Shape): string {
    return s.enter ?? (LINE_LIKE.has(s.type) ? "draw" : s.type === "point" ? "pop" : "fade");
  }

  #hideForEntry(node: Node, s: Shape): void {
    const kind = this.#enterKind(s);
    node.enterOpacity = kind === "draw" ? 1 : 0;
    node.enterDraw = kind === "draw" ? 0 : 1;
    node.enterScale = kind === "grow" || kind === "pop" ? 0.01 : 1;
    node.enterRise = kind === "fade" ? 8 : 0;
    if (kind === "draw" && !LINE_LIKE.has(s.type) && !CLOSED.has(s.type)) {
      // Zeichnen geht nur bei Umrissen; der Rest blendet ein.
      node.enterOpacity = 0;
      node.enterDraw = 1;
    }
  }

  #enter(s: Shape, tl: gsap.core.Timeline, at: number): void {
    const node = this.#nodes.get(s.id);
    if (!node) return;
    const kind = this.#enterKind(s);
    const to = { enterOpacity: 1, enterScale: 1, enterRise: 0, enterDraw: 1, onUpdate: this.#mark };
    if (kind === "none") tl.set(node, to, at);
    else if (kind === "draw") tl.to(node, { ...to, duration: LINE_LIKE.has(s.type) ? 0.8 : 0.9, ease: "power1.inOut" }, at);
    else if (kind === "pop") tl.to(node, { ...to, duration: ENTER_TIME, ease: "back.out(2.2)" }, at);
    else if (kind === "grow") tl.to(node, { ...to, duration: ENTER_TIME, ease: "power3.out" }, at);
    else tl.to(node, { ...to, duration: ENTER_TIME, ease: "power2.out" }, at);
  }

  /** Eine neu gezeichnete Form verwandelt sich von ihrer alten Fassung in die neue. */
  #morph(id: string, before: Shape, after: Shape, tl: gsap.core.Timeline, at: number): void {
    const live = this.#live.get(id) as Record<string, unknown> | undefined;
    if (!live) return;
    const from = before as unknown as Record<string, unknown>;
    const to = structuredClone(after) as unknown as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(from), ...Object.keys(to)])].filter((k) => !["id", "type", "parent", "children", "enter", "at", "sentence"].includes(k));
    const apply = (t: number) => {
      for (const k of keys) {
        const v = blend(k, from[k], k in to ? to[k] : DEFAULTS[k], t, (c) => this.#color(c, after));
        if (v === undefined) delete live[k];
        else live[k] = v;
      }
      if (t >= 1) for (const k of keys) {
        if (k in to) live[k] = structuredClone(to[k]);
        else delete live[k];
      }
      this.#dirty = true;
    };
    apply(0);
    const p = { t: 0 };
    tl.to(p, { t: 1, duration: MORPH_TIME, ease: "power2.inOut", onUpdate: () => apply(p.t), onComplete: () => apply(1) }, at);
  }

  #fields(m: Motion): string[] {
    if (m.kind === "along" || m.kind === "swap") return ["x", "y", "points", "from", "to", ...(m.turn ? ["rotate"] : [])];
    if (m.kind === "pulse" || m.kind === "shake" || m.kind === "stop") return [];
    return Object.keys(m.props);
  }

  /** Neue Bewegung auf einer Form beendet Schleifen auf denselben Feldern (wie im Modell). */
  #endConflicts(m: Motion): void {
    const fields = new Set(this.#fields(m));
    for (const [key, run] of this.#loops) {
      const hit = run.motion.target === m.target || run.motion.other === m.target;
      if (hit && (m.kind === "stop" || run.fields.some((f) => fields.has(f)))) {
        run.tween.kill();
        this.#loops.delete(key);
        if (m.kind === "stop") this.#settle(run, m.duration);
      }
    }
  }

  /** Nach stop: die Form gleitet in ihre Ruhelage zurück. */
  #settle(run: Running, duration: number): void {
    const back = (id: string, base: Record<string, unknown> | undefined) => {
      const live = this.#live.get(id) as Record<string, unknown> | undefined;
      if (!live || !base) return;
      const from = Object.fromEntries(Object.keys(base).map((k) => [k, structuredClone(live[k])]));
      const p = { t: 0 };
      const tween = gsap.to(p, {
        t: 1, duration, ease: "power2.out",
        onUpdate: () => {
          for (const k of Object.keys(base)) live[k] = blend(k, from[k], base[k], p.t, (c) => this.#color(c, live as unknown as Shape));
          this.#dirty = true;
        },
        onComplete: () => this.#extra.delete(tween),
      });
      tween.timeScale(this.#rate);
      this.#extra.add(tween);
    };
    back(run.motion.target, run.base);
    if (run.motion.other) back(run.motion.other, run.otherBase);
    const node = this.#nodes.get(run.motion.target);
    if (node && (run.motion.kind === "pulse" || run.motion.kind === "shake")) {
      node.pulse = 1;
      node.shake = 0;
      this.#dirty = true;
    }
  }

  #snapshot(id: string, fields: string[]): Record<string, unknown> | undefined {
    const live = this.#live.get(id) as Record<string, unknown> | undefined;
    if (!live) return undefined;
    return Object.fromEntries(fields.filter((f) => f in live || f in DEFAULTS).map((f) => [f, structuredClone(live[f] ?? DEFAULTS[f])]));
  }

  #startLoop(m: Motion): void {
    if (this.#loops.has(m.key) || !this.#live.has(m.target)) return;
    this.#endConflicts(m);
    const fields = this.#fields(m);
    const base = this.#snapshot(m.target, fields) ?? {};
    const otherBase = m.other ? this.#snapshot(m.other, fields) : undefined;
    const tween = this.#tween(m);
    if (!tween) return;
    tween.timeScale(this.#rate);
    if (this.#paused) tween.pause();
    this.#loops.set(m.key, { motion: m, tween, fields, base, ...(otherBase ? { otherBase } : {}) });
  }

  #startMotion(m: Motion, tl: gsap.core.Timeline): void {
    if (!this.#live.has(m.target)) return;
    this.#endConflicts(m);
    if (m.kind === "stop") return;
    const tween = this.#tween(m);
    if (!tween) return;
    // In die Zeitleiste des Satzes, damit Pause und "noch übrig" stimmen.
    tl.add(tween, tl.time());
  }

  /** Baut die eigentliche Bewegung. Die Startwerte werden erst beim Start gelesen. */
  #tween(m: Motion): gsap.core.Animation | null {
    if (!this.#live.has(m.target)) return null;
    // Immer die aktuelle Fassung holen: Schleifen laufen über Schritte hinweg, dort gibt es neue Objekte.
    const now = (id: string) => this.#live.get(id) as (Shape & Record<string, unknown>) | undefined;
    const p = { t: 0 };
    const repeat = m.loop ? -1 : Math.max(0, m.times - 1);
    const vars = { t: 1, duration: Math.max(0.05, m.duration), ease: EASE[m.ease] ?? "power2.inOut", repeat, yoyo: m.yoyo };

    if (m.kind === "pulse" || m.kind === "shake") {
      const node = this.#nodes.get(m.target);
      if (!node) return null;
      return gsap.to(p, {
        ...vars,
        yoyo: false,
        ease: "none",
        onUpdate: () => {
          if (m.kind === "pulse") node.pulse = 1 + 0.16 * Math.sin(Math.PI * p.t);
          else node.shake = 7 * Math.sin(p.t * Math.PI * 6) * (1 - p.t);
          this.#dirty = true;
        },
        onComplete: () => {
          node.pulse = 1;
          node.shake = 0;
          this.#dirty = true;
        },
      });
    }

    if (m.kind === "along" && m.path && m.path.length >= 2) {
      const path = m.path;
      const lengths = [0];
      for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
      const total = lengths.at(-1) || 1;
      const at = (t: number): { p: Xy; a: number } => {
        const d = Math.min(1, Math.max(0, t)) * total;
        let i = 1;
        while (i < path.length - 1 && lengths[i]! < d) i++;
        const a = path[i - 1]!;
        const b = path[i]!;
        const len = lengths[i]! - lengths[i - 1]! || 1;
        const k = (d - lengths[i - 1]!) / len;
        return { p: [lerp(a[0], b[0], k), lerp(a[1], b[1], k)], a: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
      };
      return gsap.to(p, {
        ...vars,
        onUpdate: () => {
          const live = now(m.target);
          if (!live) return;
          const { p: q, a } = at(p.t);
          Object.assign(live, centerAt(live, q, this.get));
          if (m.turn) live.rotate = a;
          this.#dirty = true;
        },
      });
    }

    if (m.kind === "swap" && m.other) {
      const otherId = m.other;
      if (!this.#live.has(otherId)) return null;
      let cs: Xy | null = null;
      let co: Xy = [0, 0];
      return gsap.to(p, {
        ...vars,
        onUpdate: () => {
          // Startwerte erst beim ersten Bild lesen (vorher kann sich noch etwas bewegt haben).
          const live = now(m.target);
          const other = now(otherId);
          if (!live || !other) return;
          if (!cs) {
            cs = center(live, this.get);
            co = center(other, this.get);
          }
          const mid: Xy = [(cs[0] + co[0]) / 2, (cs[1] + co[1]) / 2];
          const d = Math.hypot(cs[0] - mid[0], cs[1] - mid[1]) || 1;
          const u: Xy = [(cs[0] - mid[0]) / d, (cs[1] - mid[1]) / d];
          const n: Xy = [-u[1], u[0]];
          const h = Math.min(d, 46);
          const a = Math.PI * p.t;
          const off: Xy = [u[0] * d * Math.cos(a) + n[0] * h * Math.sin(a), u[1] * d * Math.cos(a) + n[1] * h * Math.sin(a)];
          Object.assign(live, centerAt(live, [mid[0] + off[0], mid[1] + off[1]], this.get));
          Object.assign(other, centerAt(other, [mid[0] - off[0], mid[1] - off[1]], this.get));
          this.#dirty = true;
        },
      });
    }

    // Normale Bewegung: alle Felder von ihrem Wert beim Start zum Ziel.
    let from: Record<string, unknown> | null = null;
    const keys = Object.keys(m.props);
    return gsap.to(p, {
      ...vars,
      onUpdate: () => {
        const live = now(m.target);
        if (!live) return;
        from ??= Object.fromEntries(keys.map((k) => [k, structuredClone(live[k])]));
        for (const k of keys) live[k] = blend(k, from[k], m.props[k], p.t, (c) => this.#color(c, live));
        this.#dirty = true;
      },
    });
  }

  // ---------------------------------------------------------------- DOM

  #syncDom(): void {
    for (const s of this.#list) {
      let node = this.#nodes.get(s.id);
      if (!node) {
        node = this.#makeNode(s);
        this.#nodes.set(s.id, node);
      }
      const parent = s.parent ? this.#nodes.get(s.parent)?.body : this.#layer;
      (parent ?? this.#layer).append(node.root);
    }
  }

  #makeNode(s: Shape): Node {
    const root = document.createElementNS(NS, "g");
    root.dataset.id = s.id;
    root.classList.add("cs", `cs-${s.type}`);
    const fx = el("g", root, { class: "fx" });
    const body = el("g", fx);
    return { id: s.id, type: s.type, root, fx, body, parts: {}, enterOpacity: 1, enterScale: 1, enterRise: 0, enterDraw: 1, pulse: 1, shake: 0, key: "" };
  }

  #dropNode(node: Node, animate: boolean): void {
    if (!animate || !node.root.isConnected) {
      node.root.remove();
      return;
    }
    const tween = gsap.to(node.root, {
      opacity: 0, duration: FADE_OUT, ease: "power1.out",
      onComplete: () => {
        node.root.remove();
        this.#extra.delete(tween);
      },
    });
    this.#extra.add(tween);
  }

  // ---------------------------------------------------------------- Zeichnen

  #color(value: unknown, s: Shape): string {
    const v = typeof value === "string" ? value : undefined;
    if (v && v.startsWith("#")) return v;
    if (v && Object.hasOwn(this.#palette, v)) return this.#palette[v as ColorName];
    return this.#palette[s.type === "point" ? "accent" : "ink"];
  }

  #style(s: Shape): Style {
    const p = this.#palette;
    const line = this.#color(s.color, s);
    const neutral = !s.color || s.color === "ink" || s.color === "gray";
    const mode = s.fill ?? (CLOSED.has(s.type) ? "light" : "none");
    const fill = mode === "none" ? "none" : mode === "solid" ? line : mix(p.paper, line, neutral ? 0.07 : 0.15);
    const width = s.stroke ?? (LINE_LIKE.has(s.type) ? 2.5 : 2);
    const text = mode === "solid" ? (luminance(line) > 0.42 ? LIGHT.ink : "#ffffff") : neutral ? p.ink : mix(line, p.ink, 0.35);
    const dash = s.dash ? `${f1(width * 3.2)} ${f1(width * 2.4)}` : null;
    return { line, fill, width, text, dash, neutral };
  }

  /** Umriss: Farbe, Stärke, gestrichelt und wie weit gezeichnet. */
  #outline(e: SVGElement, s: Shape, node: Node, st: Style, fill = "none"): void {
    const drawn = Math.min(s.drawn ?? 1, node.enterDraw);
    const partial = drawn < 0.999;
    set(e, {
      stroke: st.width > 0 ? st.line : "none",
      "stroke-width": st.width,
      fill,
      "fill-opacity": fill === "none" ? null : String(Math.max(0, Math.min(1, partial ? drawn * drawn : 1))),
      pathLength: partial ? 1 : null,
      "stroke-dasharray": partial ? `${Math.max(0, drawn)} 2` : st.dash,
      "stroke-dashoffset": null,
    });
  }

  #part<K extends keyof SVGElementTagNameMap>(node: Node, name: string, tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
    let e = node.parts[name] as SVGElementTagNameMap[K] | undefined;
    if (!e || e.tagName !== tag) {
      e = el(tag, parent ?? node.body, attrs);
      node.parts[name] = e;
    }
    return e;
  }

  /** Text innerhalb einer Form, zentriert, umgebrochen und notfalls verkleinert. */
  #inner(node: Node, s: Shape & { text?: string; textSize?: number }, cx: number, cy: number, w: number, h: number, color: string): void {
    const t = this.#part(node, "label", "text", { "text-anchor": "middle", class: "cv-in" });
    const text = s.text ?? "";
    if (!text) {
      setLines(t, [], cx, cy, 12);
      return;
    }
    const want = s.textSize ?? INNER_TEXT_SIZE;
    const r = fit(text, want, false, Math.max(10, w), Math.max(10, h));
    setLines(t, r.lines, cx, cy, r.size);
    set(t, { fill: color, opacity: String(Math.min(1, Math.min(s.drawn ?? 1, node.enterDraw) * 1.2)) });
  }

  /** Beschriftung an einer Stelle, mit Rand in Hintergrundfarbe (lesbar über Linien). */
  #label(node: Node, text: string, x: number, y: number, size: number, color = "none", anchor: "start" | "middle" | "end" = "middle", name = "label"): void {
    const t = this.#part(node, name, "text", { class: "cv-halo" });
    set(t, { "text-anchor": anchor, fill: color, stroke: this.#palette.stage, "stroke-width": Math.max(3, size * 0.22) });
    setLines(t, text ? text.split("\n") : [], x, y, size);
  }

  #render(): void {
    this.#dirty = false;
    for (const s of this.#list) {
      const live = this.#live.get(s.id);
      const node = this.#nodes.get(s.id);
      if (!live || !node) continue;
      try {
        this.#update(node, live);
      } catch (error) {
        console.warn(`[Lernbegleiter] Form "${s.id}" nicht zeichenbar:`, error);
      }
    }
  }

  #update(node: Node, s: Shape): void {
    const get = this.get;
    // Eigene Lage: Gruppen wie ihre Kinder es brauchen, sonst um den Mittelpunkt (oder pivot).
    let c: Xy;
    if (s.type === "group") {
      const [px, py] = s.pivot ?? [0, 0];
      const sc = s.scale ?? 1;
      set(node.root, { transform: `translate(${f1(s.x + px)} ${f1(s.y + py)}) rotate(${f1(s.rotate ?? 0)}) scale(${sc}) translate(${f1(-px)} ${f1(-py)})` });
      c = this.#groupCenter(s);
    } else {
      c = center(s, get);
      const pv = s.pivot ? toCanvas(s, s.pivot, get) : c;
      const rot = s.rotate ?? 0;
      const sc = s.scale ?? 1;
      set(node.root, { transform: rot || sc !== 1 ? `translate(${f1(pv[0])} ${f1(pv[1])}) rotate(${f1(rot)}) scale(${sc}) translate(${f1(-pv[0])} ${f1(-pv[1])})` : null });
    }
    const k = node.enterScale * node.pulse;
    const parts: string[] = [];
    if (node.shake || node.enterRise) parts.push(`translate(${f1(node.shake)} ${f1(node.enterRise)})`);
    if (Math.abs(k - 1) > 1e-3) parts.push(`translate(${f1(c[0])} ${f1(c[1])}) scale(${Math.max(0.001, k)}) translate(${f1(-c[0])} ${f1(-c[1])})`);
    set(node.fx, { transform: parts.length ? parts.join(" ") : null, opacity: String(Math.max(0, Math.min(1, node.enterOpacity * (s.opacity ?? 1)))) });
    node.root.classList.toggle("hl", this.#highlight.has(s.id));
    if (s.type === "text" || s.type === "math") {
      // Texte leuchten nicht (das verwischt die Schrift), sondern bekommen einen Textmarker dahinter.
      node.root.classList.add("cv-plain");
      const b = bounds(s, get);
      set(this.#part(node, "marker", "rect", { class: "cv-marker", rx: 8 }), { x: f1(b.x - 8), y: f1(b.y - 4), width: f1(b.w + 16), height: f1(b.h + 8) });
    }

    const st = this.#style(s);
    switch (s.type) {
      case "group":
        return;
      case "rect": {
        const [x, y] = toCanvas(s, [s.x, s.y], get);
        const r = this.#part(node, "shape", "rect");
        set(r, { x, y, width: Math.max(0, s.w), height: Math.max(0, s.h), rx: Math.min(s.r ?? 10, s.w / 2, s.h / 2) });
        this.#outline(r, s, node, st, st.fill);
        this.#inner(node, s, x + s.w / 2, y + s.h / 2, s.w - 16, s.h - 8, st.text);
        return;
      }
      case "circle": {
        const [x, y] = toCanvas(s, [s.x, s.y], get);
        const e = this.#part(node, "shape", "circle");
        set(e, { cx: x, cy: y, r: Math.max(0, s.r) });
        this.#outline(e, s, node, st, st.fill);
        this.#inner(node, s, x, y, s.r * 1.6, s.r * 1.3, st.text);
        return;
      }
      case "ellipse": {
        const [x, y] = toCanvas(s, [s.x, s.y], get);
        const e = this.#part(node, "shape", "ellipse");
        set(e, { cx: x, cy: y, rx: Math.max(0, s.rx), ry: Math.max(0, s.ry) });
        this.#outline(e, s, node, st, st.fill);
        this.#inner(node, s, x, y, s.rx * 1.5, s.ry * 1.3, st.text);
        return;
      }
      case "polygon": {
        const pts = s.points.map((p) => toCanvas(s, p, get));
        const e = this.#part(node, "shape", "path");
        set(e, { d: polyline(pts, true), "stroke-linejoin": "round" });
        this.#outline(e, s, node, st, st.fill);
        const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
        const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        const b = bounds(s, get);
        this.#inner(node, s, cx, cy, b.w * 0.55, b.h * 0.5, st.text);
        return;
      }
      case "arc": {
        const [x, y] = toCanvas(s, [s.x, s.y], get);
        const a0 = (s.start * Math.PI) / 180;
        let sweep = s.end - s.start;
        if (Math.abs(sweep) >= 360) sweep = 359.99 * Math.sign(sweep);
        const a1 = ((s.start + sweep) * Math.PI) / 180;
        const p0: Xy = [x + s.r * Math.cos(a0), y - s.r * Math.sin(a0)];
        const p1: Xy = [x + s.r * Math.cos(a1), y - s.r * Math.sin(a1)];
        const large = Math.abs(sweep) > 180 ? 1 : 0;
        const dir = sweep > 0 ? 0 : 1;
        const arc = `A${f1(s.r)},${f1(s.r)} 0 ${large} ${dir} ${pt(p1)}`;
        const filled = (s.fill ?? "none") !== "none";
        const wedge = this.#part(node, "wedge", "path");
        set(wedge, { d: filled ? `M${pt([x, y])}L${pt(p0)}${arc}Z` : "", fill: filled ? st.fill : "none", stroke: "none", "fill-opacity": String(Math.min(s.drawn ?? 1, node.enterDraw)) });
        const e = this.#part(node, "shape", "path");
        set(e, { d: `M${pt(p0)}${arc}`, "stroke-linecap": "round" });
        this.#outline(e, s, node, st);
        if (s.text) {
          const mid = (a0 + a1) / 2;
          const size = s.textSize ?? LINE_TEXT_SIZE;
          const rr = s.r + size * 0.85;
          this.#label(node, s.text, x + rr * Math.cos(mid), y - rr * Math.sin(mid), size, st.neutral ? this.#palette.ink : st.line);
        } else this.#label(node, "", 0, 0, 12);
        return;
      }
      case "line":
      case "spring":
        return this.#updateLine(node, s, st);
      case "path": {
        const pts = s.points.map((p) => toCanvas(s, p, get));
        const heads = s.arrow ?? "none";
        const size = 9 + st.width * 1.6;
        const trimmed = [...pts];
        if (!s.closed && pts.length >= 2) {
          if (heads === "end" || heads === "both") trimmed[trimmed.length - 1] = pullBack(pts.at(-1)!, pts.at(-2)!, size * 0.7);
          if (heads === "start" || heads === "both") trimmed[0] = pullBack(pts[0]!, pts[1]!, size * 0.7);
        }
        const e = this.#part(node, "shape", "path");
        set(e, { d: s.smooth ? smoothPath(trimmed, Boolean(s.closed)) : polyline(trimmed, Boolean(s.closed)), "stroke-linejoin": "round", "stroke-linecap": "round" });
        this.#outline(e, s, node, st, s.closed ? st.fill : "none");
        const drawn = Math.min(s.drawn ?? 1, node.enterDraw);
        this.#heads(node, st, !s.closed && (heads === "end" || heads === "both") ? [pts.at(-1)!, pts.at(-2)!] : null, !s.closed && (heads === "start" || heads === "both") ? [pts[0]!, pts[1]!] : null, size, drawn);
        return;
      }
      case "text": {
        const [x, y] = toCanvas(s, [s.x, s.y], get);
        const size = s.size ?? TEXT_SIZE;
        const value = displayText(s);
        const lines = s.w ? wrap(value, size, Boolean(s.bold), s.w) : value.split("\n");
        const anchor = s.align === "left" ? "start" : s.align === "right" ? "end" : "middle";
        this.#label(node, lines.join("\n"), x, y, size, this.#color(s.color, s), anchor);
        set(node.parts.label!, { "font-weight": s.bold ? 650 : null });
        return;
      }
      case "math":
        return this.#updateMath(node, s);
      case "icon": {
        const [x, y] = toCanvas(s, [s.x, s.y], get);
        const size = s.size ?? 48;
        const g = this.#part(node, "icon", "g", { "stroke-linecap": "round", "stroke-linejoin": "round" });
        if (node.key !== s.name) {
          node.key = s.name;
          g.innerHTML = Object.hasOwn(ICON_SHAPES, s.name) ? (ICON_SHAPES as Record<string, string>)[s.name]! : "";
        }
        set(g, { transform: `translate(${f1(x - size / 2)} ${f1(y - size / 2)}) scale(${f1(size / 24)})`, stroke: st.line, fill: "none", "stroke-width": f1((s.stroke ?? 2) * (24 / Math.max(24, size)) * 1.6) });
        g.style.color = st.line;
        return;
      }
      case "code":
        return this.#updateCode(node, s);
      case "table":
        return this.#updateTable(node, s, st);
      case "axes":
        return this.#updateAxes(node, s);
      case "curve": {
        const a = get(s.in);
        const e = this.#part(node, "shape", "path", { "stroke-linejoin": "round", "stroke-linecap": "round" });
        if (!a || a.type !== "axes") {
          set(e, { d: "" });
          return;
        }
        const m = axesMap(a);
        const [d0, d1] = s.domain ?? a.xRange;
        const f = compiled(s.fn, Object.keys(s.params ?? {}));
        const [ylo, yhi] = [Math.min(...a.yRange), Math.max(...a.yRange)];
        const slack = (yhi - ylo) * 0.02;
        let d = "";
        let pen = false;
        let lastIn: Xy | null = null;
        const N = 240;
        for (let i = 0; i <= N && f; i++) {
          const x = d0 + ((d1 - d0) * i) / N;
          const y = f(x, s.params ?? {});
          const ok = Number.isFinite(y) && y >= ylo - slack && y <= yhi + slack;
          if (!ok) {
            // Am Rand abschneiden statt in die Unendlichkeit zeichnen.
            if (pen && Number.isFinite(y) && lastIn) d += `L${pt([m.px(x), m.py(Math.min(yhi + slack, Math.max(ylo - slack, y)))])}`;
            pen = false;
            lastIn = null;
            continue;
          }
          const q: Xy = [m.px(x), m.py(y)];
          if (!pen && i > 0) {
            const xp = d0 + ((d1 - d0) * (i - 1)) / N;
            const yp = f(xp, s.params ?? {});
            if (Number.isFinite(yp)) d += `M${pt([m.px(xp), m.py(Math.min(yhi + slack, Math.max(ylo - slack, yp)))])}L${pt(q)}`;
            else d += `M${pt(q)}`;
          } else d += `${pen ? "L" : "M"}${pt(q)}`;
          pen = true;
          lastIn = q;
        }
        set(e, { d });
        this.#outline(e, s, node, st);
        if (s.text) {
          // Beschriftung am rechten Ende der sichtbaren Kurve.
          let spot: Xy | null = null;
          for (let i = N; i >= 0 && f; i--) {
            const x = d0 + ((d1 - d0) * i) / N;
            const y = f(x, s.params ?? {});
            if (Number.isFinite(y) && y >= ylo && y <= yhi) {
              spot = [m.px(x), m.py(y)];
              break;
            }
          }
          const size = s.textSize ?? LINE_TEXT_SIZE;
          if (spot) this.#label(node, s.text, spot[0] - 4, spot[1] - size * 0.9, size, st.line, "end");
        } else this.#label(node, "", 0, 0, 12);
        set(node.parts.label!, { opacity: String(Math.min(s.drawn ?? 1, node.enterDraw)) });
        return;
      }
      case "point": {
        const [x, y] = pointXy(s, get);
        const r = s.r ?? 6;
        const dot = this.#part(node, "shape", "circle");
        const color = this.#color(s.color, s);
        set(dot, { cx: x, cy: y, r, fill: s.fill === "none" ? this.#palette.paper : color, stroke: s.fill === "none" ? color : this.#palette.stage, "stroke-width": s.fill === "none" ? 2.5 : 2 });
        if (s.text) {
          const size = s.textSize ?? LINE_TEXT_SIZE;
          const [ox, oy, anchor] = labelOffset(s.labelPos ?? "top-right", r + 6, size);
          this.#label(node, s.text, x + ox, y + oy, size, st.neutral ? this.#palette.ink : mix(color, this.#palette.ink, 0.25), anchor);
        } else this.#label(node, "", 0, 0, 12);
        return;
      }
    }
  }

  #groupCenter(g: GroupShape): Xy {
    const kids = g.children.map(this.get).filter((k): k is Shape => !!k);
    if (!kids.length) return [0, 0];
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const k of kids) {
      const b = bounds(k, this.get);
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
    }
    return Number.isFinite(x0 + y0 + x1 + y1) ? [(x0 + x1) / 2, (y0 + y1) / 2] : [0, 0];
  }

  /** Wo eine Linie an einer Form endet: an ihrem Rand, nicht in ihrer Mitte. */
  #end(e: End, owner: Shape, toward: Xy | null): Xy {
    if (typeof e !== "string") return toCanvas(owner, e, this.get);
    const t = this.get(e);
    if (!t) return [0, 0];
    const c = toWorld(t, center(t, this.get), this.get);
    let scale = t.scale ?? 1;
    for (let p = t.parent ? this.get(t.parent) : undefined, guard = 0; p && guard < 5; p = p.parent ? this.get(p.parent) : undefined, guard++) scale *= p.scale ?? 1;
    const local = (q: Xy) => (owner.parent ? fromWorld(owner, q, this.get) : q);
    if (!toward) return local(c);
    const dx = toward[0] - c[0];
    const dy = toward[1] - c[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return local(c);
    const ux = dx / len;
    const uy = dy / len;
    let dist: number;
    const gap = 4;
    if (t.type === "circle" || t.type === "point") {
      dist = (t.type === "circle" ? t.r : (t.r ?? 6)) * scale;
    } else if (t.type === "ellipse") {
      const rx = t.rx * scale;
      const ry = t.ry * scale;
      dist = 1 / Math.sqrt((ux / rx) ** 2 + (uy / ry) ** 2);
    } else {
      const b = bounds(t, this.get);
      const hw = (b.w / 2) * scale;
      const hh = (b.h / 2) * scale;
      dist = Math.min(Math.abs(ux) > 1e-6 ? hw / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? hh / Math.abs(uy) : Infinity);
    }
    if (!Number.isFinite(dist)) dist = 0;
    const d = Math.min(dist + gap, len * 0.48);
    return local([c[0] + ux * d, c[1] + uy * d]);
  }

  /** Mittelpunkt eines Linienendes in Koordinaten der Fläche (für die Richtung). */
  #endCenter(e: End, owner: Shape): Xy {
    if (typeof e !== "string") return toWorld(owner, toCanvas(owner, e, this.get), this.get);
    const t = this.get(e);
    return t ? toWorld(t, center(t, this.get), this.get) : [0, 0];
  }

  #updateLine(node: Node, s: Shape & { type: "line" | "spring" }, st: Style): void {
    const ca = this.#endCenter(s.from, s);
    const cb = this.#endCenter(s.to, s);
    const bend = s.type === "line" ? (s.bend ?? 0) : 0;
    // Richtung zum Kontrollpunkt (bei gebogenen Linien), sonst zum anderen Ende.
    const ctrlWorld = bend ? bendControl(ca, cb, bend) : null;
    let a = this.#end(s.from, s, ctrlWorld ?? cb);
    let b = this.#end(s.to, s, ctrlWorld ?? ca);
    const drawn = Math.min(s.drawn ?? 1, node.enterDraw);
    const e = this.#part(node, "shape", "path", { "stroke-linecap": "round", "stroke-linejoin": "round" });
    if (s.type === "spring") {
      const coils = Math.max(2, Math.min(40, Math.round(s.coils ?? 8)));
      const width = s.width ?? 14;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const u: Xy = [dx / len, dy / len];
      const n: Xy = [-u[1], u[0]];
      const lead = Math.min(14, len * 0.12);
      const pts: Xy[] = [a, [a[0] + u[0] * lead, a[1] + u[1] * lead]];
      const body = len - 2 * lead;
      for (let i = 0; i < coils * 2; i++) {
        const t = lead + (body * (i + 0.5)) / (coils * 2);
        const side = i % 2 === 0 ? 1 : -1;
        pts.push([a[0] + u[0] * t + n[0] * width * side, a[1] + u[1] * t + n[1] * width * side]);
      }
      pts.push([b[0] - u[0] * lead, b[1] - u[1] * lead], b);
      set(e, { d: polyline(pts) });
      this.#outline(e, s, node, st);
      return;
    }
    const heads = s.arrow ?? "none";
    const size = 9 + st.width * 1.6;
    const ctrl = bend ? bendControl(a, b, bend) : null;
    const endFrom = ctrl ?? a;
    const startFrom = ctrl ?? b;
    const tipEnd = b;
    const tipStart = a;
    if (heads === "end" || heads === "both") b = pullBack(b, endFrom, size * 0.7);
    if (heads === "start" || heads === "both") a = pullBack(a, startFrom, size * 0.7);
    set(e, { d: ctrl ? `M${pt(a)}Q${pt(ctrl)} ${pt(b)}` : `M${pt(a)}L${pt(b)}` });
    this.#outline(e, s, node, st);
    this.#heads(node, st, heads === "end" || heads === "both" ? [tipEnd, endFrom] : null, heads === "start" || heads === "both" ? [tipStart, startFrom] : null, size, drawn);
    if (s.text) {
      // Beschriftung über der Mitte (bei gebogenen Linien auf dem Bogen).
      const mid: Xy = ctrl ? [0.25 * tipStart[0] + 0.5 * ctrl[0] + 0.25 * tipEnd[0], 0.25 * tipStart[1] + 0.5 * ctrl[1] + 0.25 * tipEnd[1]] : [(tipStart[0] + tipEnd[0]) / 2, (tipStart[1] + tipEnd[1]) / 2];
      const dx = tipEnd[0] - tipStart[0];
      const dy = tipEnd[1] - tipStart[1];
      const len = Math.hypot(dx, dy) || 1;
      let n: Xy = [dy / len, -dx / len];
      if (n[1] > 0 || (Math.abs(n[1]) < 1e-6 && n[0] < 0)) n = [-n[0], -n[1]];
      const size2 = s.textSize ?? LINE_TEXT_SIZE;
      const vertical = Math.abs(dx) < Math.abs(dy) * 0.5;
      const off = size2 * 0.85;
      const x = mid[0] + (vertical ? off * Math.sign(n[0] || 1) * 0.6 : n[0] * off);
      const y = mid[1] + (vertical ? 0 : n[1] * off);
      this.#label(node, s.text, x, y, size2, st.neutral ? this.#palette.ink : mix(st.line, this.#palette.ink, 0.3), vertical ? (n[0] >= 0 ? "start" : "end") : "middle");
      set(node.parts.label!, { opacity: String(Math.max(0, (drawn - 0.5) * 2)) });
    } else this.#label(node, "", 0, 0, 12);
  }

  #heads(node: Node, st: Style, end: [Xy, Xy] | null, start: [Xy, Xy] | null, size: number, drawn: number): void {
    const h = this.#part(node, "heads", "path");
    const d = [end ? headPath(end[0], end[1], size) : "", start ? headPath(start[0], start[1], size) : ""].join("");
    set(h, { d, fill: st.line, stroke: st.line, "stroke-width": 1, "stroke-linejoin": "round", opacity: String(Math.max(0, Math.min(1, (drawn - 0.85) / 0.15))) });
  }

  #updateMath(node: Node, s: Shape & { type: "math" }): void {
    const [x, y] = toCanvas(s, [s.x, s.y], this.get);
    const size = s.size ?? 26;
    // So breit, wie die Fläche um die Mitte herum Platz hat (die Formel steht mittig, ein Überhang bleibt sichtbar).
    const w = s.parent ? 940 : Math.max(60, 2 * Math.min(x, CANVAS_W - x, 470));
    const h = size * 4;
    const fo = this.#part(node, "fo", "foreignObject");
    set(fo, { x: x - w / 2, y: y - h / 2, width: w, height: h });
    if (node.key !== s.latex) {
      node.key = s.latex;
      const div = formulaNode(s.latex);
      div.classList.add("cv-formula");
      fo.replaceChildren(div);
    }
    const div = fo.firstElementChild as HTMLElement | null;
    if (div) {
      div.style.fontSize = `${size}px`;
      div.style.color = this.#color(s.color, s);
    }
  }

  #updateCode(node: Node, s: Shape & { type: "code" }): void {
    const [x, y] = toCanvas(s, [s.x, s.y], this.get);
    const size = s.size ?? 16;
    const lines = s.text.split("\n");
    const lh = size * 1.5;
    const pad = 12;
    const w = Math.max(...lines.map((l) => textWidth(l.replace(/\t/g, "    "), size, false, true))) + 2 * pad + 6;
    const h = lines.length * lh + 2 * pad;
    const p = this.#palette;
    const dark = p === DARK;
    const bg = this.#part(node, "bg", "rect");
    set(bg, { x, y, width: w, height: h, rx: 8, fill: dark ? "#20272d" : "#ffffff", stroke: s.color ? this.#color(s.color, s) : p.gray, "stroke-width": s.color ? 2 : 1.2 });
    const key = `${s.text}|${size}|${(s.highlightLines ?? []).join(",")}|${dark}`;
    const g = this.#part(node, "lines", "g", { class: "cv-mono" });
    if (node.key !== key) {
      node.key = key;
      g.replaceChildren();
      const colors = { plain: p.ink, kw: dark ? "#8fb8ff" : "#1f4fb3", num: dark ? "#ffb36b" : "#a3530b", str: dark ? "#8fdca6" : "#1d7a40", com: p.gray };
      lines.forEach((line, i) => {
        if (s.highlightLines?.includes(i + 1)) el("rect", g, { class: "hlbar", x: 3, y: pad + i * lh - 1, width: w - 6, height: lh + 2, rx: 4, fill: dark ? "#443410" : "#fff1cf" });
        const t = el("text", g, { x: pad, y: pad + i * lh + lh * 0.7, "font-size": size, "xml:space": "preserve" });
        for (const tok of tokens(line.replace(/\t/g, "    "))) {
          const span = el("tspan", t, { fill: colors[tok.kind] });
          if (tok.kind === "kw") span.setAttribute("font-weight", "600");
          span.textContent = tok.text;
        }
      });
    }
    set(g, { transform: `translate(${f1(x)} ${f1(y)})` });
  }

  #updateTable(node: Node, s: Shape & { type: "table" }, st: Style): void {
    const [x, y] = toCanvas(s, [s.x, s.y], this.get);
    const size = s.size ?? 17;
    const p = this.#palette;
    const key = JSON.stringify([s.columns, s.rows, size, s.highlightRows, s.highlightColumns, s.highlightCells, s.color, p === DARK]);
    const g = this.#part(node, "table", "g");
    if (node.key !== key) {
      node.key = key;
      g.replaceChildren();
      const cols = Math.max(s.columns.length, ...s.rows.map((r) => r.length));
      const widths = Array.from({ length: cols }, (_, i) => Math.max(textWidth(s.columns[i] ?? "", size, true), ...s.rows.map((r) => textWidth(r[i] ?? "", size))) + 24);
      const rh = size * 2;
      const total = widths.reduce((a, b) => a + b, 0);
      const hasHead = s.columns.length > 0;
      const rowsH = (s.rows.length + (hasHead ? 1 : 0)) * rh;
      const hlFill = p === DARK ? "#443410" : "#fff1cf";
      el("rect", g, { x: 0, y: 0, width: total, height: rowsH, rx: 6, fill: p.paper, stroke: st.neutral ? p.gray : st.line, "stroke-width": 1.4 });
      if (hasHead) el("rect", g, { x: 0, y: 0, width: total, height: rh, rx: 6, fill: mix(p.paper, st.neutral ? p.accent : st.line, 0.16) });
      const hlCell = (r: number, c: number) => Boolean(s.highlightRows?.includes(r) || s.highlightColumns?.includes(c) || s.highlightCells?.some(([a, b]) => a === r && b === c));
      s.rows.forEach((row, r) => {
        let cx = 0;
        for (let c = 0; c < cols; c++) {
          if (hlCell(r + 1, c + 1)) el("rect", g, { x: cx + 1, y: (r + (hasHead ? 1 : 0)) * rh + 1, width: widths[c]! - 2, height: rh - 2, fill: hlFill });
          cx += widths[c]!;
        }
      });
      // Linien zwischen Zeilen und Spalten.
      for (let r = 1; r < s.rows.length + (hasHead ? 1 : 0); r++) el("line", g, { x1: 0, x2: total, y1: r * rh, y2: r * rh, stroke: p.gray, "stroke-opacity": 0.35, "stroke-width": 1 });
      let cx = 0;
      for (let c = 0; c < cols - 1; c++) {
        cx += widths[c]!;
        el("line", g, { x1: cx, x2: cx, y1: 0, y2: rowsH, stroke: p.gray, "stroke-opacity": 0.35, "stroke-width": 1 });
      }
      const cell = (text: string, r: number, c: number, bold: boolean) => {
        const left = widths.slice(0, c).reduce((a, b) => a + b, 0);
        const t = el("text", g, { x: left + widths[c]! / 2, y: r * rh + rh / 2 + size * 0.35, "text-anchor": "middle", "font-size": size, fill: p.ink });
        if (bold) t.setAttribute("font-weight", "650");
        t.textContent = text;
      };
      s.columns.forEach((c, i) => cell(c, 0, i, true));
      s.rows.forEach((row, r) => row.forEach((v, c) => cell(v, r + (hasHead ? 1 : 0), c, false)));
    }
    set(g, { transform: `translate(${f1(x)} ${f1(y)})` });
  }

  #updateAxes(node: Node, s: AxesShape): void {
    const g = this.#part(node, "axes", "g");
    const p = this.#palette;
    const key = JSON.stringify([s.x, s.y, s.w, s.h, s.xRange, s.yRange, s.grid, s.xLabel, s.yLabel, s.hidden, s.color, p === DARK]);
    if (node.key === key) return;
    node.key = key;
    g.replaceChildren();
    if (s.hidden) return;
    const m = axesMap(s);
    const [x0, x1] = [Math.min(...s.xRange), Math.max(...s.xRange)];
    const [y0, y1] = [Math.min(...s.yRange), Math.max(...s.yRange)];
    const axisColor = s.color ? this.#color(s.color, s) : p.gray;
    const ox = x0 <= 0 && 0 <= x1 ? m.px(0) : s.x;
    const oy = y0 <= 0 && 0 <= y1 ? m.py(0) : s.y + s.h;
    const xt = ticks(x0, x1, Math.max(2, Math.floor(s.w / 70)));
    const yt = ticks(y0, y1, Math.max(2, Math.floor(s.h / 50)));
    if (s.grid) {
      for (const v of xt) el("line", g, { x1: m.px(v), x2: m.px(v), y1: s.y, y2: s.y + s.h, stroke: p.gray, "stroke-opacity": 0.22, "stroke-width": 1 });
      for (const v of yt) el("line", g, { x1: s.x, x2: s.x + s.w, y1: m.py(v), y2: m.py(v), stroke: p.gray, "stroke-opacity": 0.22, "stroke-width": 1 });
    }
    const arrow = (tip: Xy, from: Xy) => el("path", g, { d: headPath(tip, from, 10), fill: axisColor });
    el("line", g, { x1: s.x, x2: s.x + s.w + 6, y1: oy, y2: oy, stroke: axisColor, "stroke-width": 1.6 });
    arrow([s.x + s.w + 12, oy], [s.x, oy]);
    el("line", g, { x1: ox, x2: ox, y1: s.y + s.h, y2: s.y - 6, stroke: axisColor, "stroke-width": 1.6 });
    arrow([ox, s.y - 12], [ox, s.y + s.h]);
    const size = 14;
    const num = (text: string, x: number, y: number, anchor: string) => {
      const t = el("text", g, { x, y, "text-anchor": anchor, "font-size": size, fill: p.gray, class: "cv-halo", stroke: p.stage, "stroke-width": 3 });
      t.textContent = text;
    };
    for (const v of xt) {
      if (Math.abs(m.px(v) - ox) < 2 && oy !== s.y + s.h) continue;
      el("line", g, { x1: m.px(v), x2: m.px(v), y1: oy - 4, y2: oy + 4, stroke: axisColor, "stroke-width": 1.4 });
      num(formatValue(Math.round(v * 1e6) / 1e6), m.px(v), oy + 20, "middle");
    }
    for (const v of yt) {
      if (Math.abs(m.py(v) - oy) < 2 && ox !== s.x) continue;
      el("line", g, { x1: ox - 4, x2: ox + 4, y1: m.py(v), y2: m.py(v), stroke: axisColor, "stroke-width": 1.4 });
      num(formatValue(Math.round(v * 1e6) / 1e6), ox - 9, m.py(v) + 5, "end");
    }
    if (s.xLabel) {
      const t = el("text", g, { x: s.x + s.w + 12, y: oy - 12, "text-anchor": "middle", "font-size": 17, "font-style": "italic", fill: p.ink, class: "cv-halo", stroke: p.stage, "stroke-width": 3 });
      t.textContent = s.xLabel;
    }
    if (s.yLabel) {
      const t = el("text", g, { x: ox + 12, y: s.y - 4, "text-anchor": "start", "font-size": 17, "font-style": "italic", fill: p.ink, class: "cv-halo", stroke: p.stage, "stroke-width": 3 });
      t.textContent = s.yLabel;
    }
  }
}

function labelOffset(pos: LabelPos, gap: number, size: number): [number, number, "start" | "middle" | "end"] {
  const v = size * 0.15;
  switch (pos) {
    case "top":
      return [0, -gap - size * 0.4, "middle"];
    case "bottom":
      return [0, gap + size * 0.55, "middle"];
    case "left":
      return [-gap, v, "end"];
    case "right":
      return [gap, v, "start"];
    case "top-left":
      return [-gap * 0.8, -gap * 0.8 - v, "end"];
    case "bottom-left":
      return [-gap * 0.8, gap * 0.8 + size * 0.5, "end"];
    case "bottom-right":
      return [gap * 0.8, gap * 0.8 + size * 0.5, "start"];
    default:
      return [gap * 0.8, -gap * 0.8 - v, "start"];
  }
}
