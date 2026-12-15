/** Zeichnet ein Layout als SVG und bewegt Vorhandenes mit GSAP an seinen neuen Platz. */
import { gsap } from "gsap";
import katex from "katex";
import { ICON_SHAPES } from "./icons.js";
import { CELL_PAD_X, CELL_PAD_Y, codeChars, codeLines, CODE_PAD, ICON_SIZE, ICON_W, isBlock, LINE, type ArrowGeometry, type Layout, type Metrics, type PlotPlan, type Point, type Rect, type SequencePlan, type TextRect, type TextStyle } from "./layout.js";
import type { SceneElement, Visual } from "./types.js";

const NS = "http://www.w3.org/2000/svg";
const MOVE = 0.36;
const FADE_IN = 0.3;
const FADE_OUT = 0.2;
const SAMPLES = 40;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.append(el);
  return el;
}

/** Textbreiten messen, mit denselben Klassen wie im Bild. */
export class SvgMetrics implements Metrics {
  readonly #probe: SVGTextElement;
  readonly #formulaHost: HTMLElement;
  readonly #cache = new Map<string, number>();
  readonly #formulas = new Map<string, { w: number; h: number }>();

  constructor(svgRoot: SVGSVGElement, formulaHost: HTMLElement) {
    this.#probe = svg("text", { x: 0, y: -1000, visibility: "hidden", "aria-hidden": "true" }, svgRoot);
    this.#formulaHost = formulaHost;
  }

  text(text: string, style: TextStyle): number {
    const key = `${style}|${text}`;
    const known = this.#cache.get(key);
    if (known !== undefined) return known;
    this.#probe.setAttribute("class", `t-${style}`);
    this.#probe.textContent = text;
    let w = 0;
    try {
      w = this.#probe.getComputedTextLength();
    } catch {
      /* nicht sichtbar: Schätzung unten */
    }
    if (w > 0) this.#cache.set(key, w);
    else w = text.length * (style === "box" ? 8.4 : style === "code" ? 8 : style === "cell" || style === "head" ? 7.8 : 7.2);
    return w;
  }

  formula(latex: string): { w: number; h: number } {
    const known = this.#formulas.get(latex);
    if (known) return known;
    this.#formulaHost.replaceChildren(formulaNode(latex));
    const r = this.#formulaHost.getBoundingClientRect();
    if (r.width === 0) return { w: Math.max(60, latex.length * 9), h: 56 };
    const size = { w: Math.ceil(r.width) + 20, h: Math.ceil(r.height) + 12 };
    this.#formulas.set(latex, size);
    return size;
  }

  clear(): void {
    this.#cache.clear();
    this.#formulas.clear();
  }
}

/**
 * KaTeX als MathML: braucht keine Schriftdateien. In Claudes Sandbox sind data:-Schriften
 * gesperrt, und der Player soll nichts nachladen.
 */
export function formulaNode(latex: string): HTMLElement {
  const div = document.createElement("div");
  div.className = "formula";
  try {
    div.innerHTML = katex.renderToString(latex, { displayMode: true, output: "mathml", throwOnError: true, trust: false, strict: "ignore", maxExpand: 200, maxSize: 10 });
  } catch (error) {
    console.warn(`[Lernbegleiter] Formel nicht lesbar, als Text gezeigt: ${latex}`, error);
    div.textContent = latex;
    div.classList.add("formula-raw");
  }
  return div;
}

/** Linienzug mit gleichmäßig verteilten Punkten, zum weichen Überblenden zweier Wege. */
function resample(points: Point[], n: number): Point[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y));
  const total = lengths.at(-1) || 1;
  const out: Point[] = [];
  let seg = 1;
  for (let k = 0; k < n; k++) {
    const d = (total * k) / (n - 1);
    while (seg < points.length - 1 && lengths[seg]! < d) seg++;
    const a = points[seg - 1]!;
    const b = points[seg]!;
    const len = lengths[seg]! - lengths[seg - 1]! || 1;
    const t = Math.min(1, Math.max(0, (d - lengths[seg - 1]!) / len));
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/** Weg mit abgerundeten Ecken. Das Ende wird für die Pfeilspitze etwas gekürzt. */
function roundedPath(points: Point[], radius = 9): string {
  const p = points.map((q) => ({ ...q }));
  const last = p.at(-1)!;
  const prev = p.at(-2)!;
  const d = Math.hypot(last.x - prev.x, last.y - prev.y) || 1;
  const cut = Math.min(5, d / 2);
  last.x -= ((last.x - prev.x) / d) * cut;
  last.y -= ((last.y - prev.y) / d) * cut;
  let s = `M${p[0]!.x},${p[0]!.y}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1]!;
    const b = p[i]!;
    const c = p[i + 1]!;
    const l1 = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const l2 = Math.hypot(c.x - b.x, c.y - b.y) || 1;
    const r = Math.min(radius, l1 / 2, l2 / 2);
    s += `L${b.x - ((b.x - a.x) / l1) * r},${b.y - ((b.y - a.y) / l1) * r}Q${b.x},${b.y} ${b.x + ((c.x - b.x) / l2) * r},${b.y + ((c.y - b.y) / l2) * r}`;
  }
  return `${s}L${last.x},${last.y}`;
}

const rawPath = (points: Point[]) => `M${points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("L")}`;

function headPath(points: Point[]): string {
  const end = points.at(-1)!;
  let from = points.at(-2)!;
  for (let i = points.length - 2; i >= 0; i--) {
    from = points[i]!;
    if (Math.hypot(end.x - from.x, end.y - from.y) > 3) break;
  }
  const a = Math.atan2(end.y - from.y, end.x - from.x);
  const wing = (s: number) => `${end.x - 10 * Math.cos(a + s * 0.45)},${end.y - 10 * Math.sin(a + s * 0.45)}`;
  return `M${end.x},${end.y}L${wing(1)}L${wing(-1)}Z`;
}

/** Ein Symbol aus der festen Liste, als Gruppe in 24er-Koordinaten. Feste Formen, keine fremden Daten. */
function iconNode(name: string, parent?: Element): SVGGElement {
  const g = svg("g", { class: "icon" }, parent);
  const shape = Object.hasOwn(ICON_SHAPES, name) ? (ICON_SHAPES as Record<string, string>)[name] : undefined;
  if (shape) g.innerHTML = shape;
  g.dataset.name = name;
  return g;
}

function placeIcon(g: SVGGElement, x: number, y: number, size = ICON_SIZE): void {
  g.setAttribute("transform", `translate(${x} ${y}) scale(${size / 24})`);
}

function setLines(text: SVGTextElement, lines: string[], x: number, y: number, style: TextStyle): void {
  const key = lines.join("\n");
  if (text.dataset.lines !== key) {
    text.dataset.lines = key;
    text.replaceChildren(...lines.map((l) => Object.assign(svg("tspan"), { textContent: l })));
  }
  [...text.children].forEach((t, i) => {
    t.setAttribute("x", String(x));
    t.setAttribute("y", String(y + i * LINE[style] + LINE[style] * 0.74));
  });
}

interface Item {
  root: SVGGElement;
  kind: string;
  highlight: boolean;
  update(animate: boolean, isNew: boolean): void;
  leaving: boolean;
  /** Teil in einer anderen Ebene, blendet gemeinsam ein und aus. */
  extra?: SVGGElement;
}

interface RectItem extends Item {
  pos: Rect;
}

export class Renderer {
  readonly svg: SVGSVGElement;
  readonly metrics: SvgMetrics;
  readonly #camera: SVGGElement;
  readonly #layers: Record<"groups" | "arrows" | "nodes" | "labels", SVGGElement>;
  readonly #items = new Map<string, Item>();
  readonly #view = { x: 0, y: 0, s: 1 };
  #first = true;

  constructor(svgRoot: SVGSVGElement, formulaHost: HTMLElement) {
    this.svg = svgRoot;
    this.metrics = new SvgMetrics(svgRoot, formulaHost);
    this.#camera = svg("g", {}, svgRoot);
    this.#layers = {
      groups: svg("g", {}, this.#camera),
      arrows: svg("g", {}, this.#camera),
      nodes: svg("g", {}, this.#camera),
      labels: svg("g", {}, this.#camera),
    };
  }

  static get reducedMotion(): boolean {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  clear(): void {
    gsap.killTweensOf(this.#view);
    for (const item of this.#items.values()) this.#drop(item);
    this.#items.clear();
    this.#first = true;
  }

  #drop(item: Item): void {
    gsap.killTweensOf([item, item.root, item.extra, (item as RectItem).pos].filter(Boolean));
    item.root.remove();
    item.extra?.remove();
  }

  /** Zeigt ein Layout. `width`/`height` ist die Bühne in CSS-Pixeln, `scale` der Maßstab. */
  render(visual: Visual, layout: Layout, stage: { width: number; height: number; scale: number; narrow: boolean }, animate: boolean): void {
    const motion = animate && !Renderer.reducedMotion;
    this.svg.setAttribute("viewBox", `0 0 ${stage.width} ${stage.height}`);

    const target = {
      s: stage.scale,
      x: (stage.width - layout.width * stage.scale) / 2,
      y: (stage.height - layout.height * stage.scale) / 2,
    };
    const applyView = () => this.#camera.setAttribute("transform", `translate(${this.#view.x} ${this.#view.y}) scale(${this.#view.s})`);
    gsap.killTweensOf(this.#view);
    if (motion && !this.#first) gsap.to(this.#view, { ...target, duration: MOVE, ease: "power2.inOut", onUpdate: applyView });
    else {
      Object.assign(this.#view, target);
      applyView();
    }

    const wanted = new Set<string>();
    const lit = new Set(visual.highlight);
    const put = (key: string, make: () => Item, id: string | null) => {
      wanted.add(key);
      let item = this.#items.get(key);
      const isNew = !item || item.leaving;
      if (item?.leaving) {
        this.#drop(item);
        item = undefined;
      }
      if (!item) {
        item = make();
        this.#items.set(key, item);
      }
      item.highlight = id !== null && lit.has(id);
      item.root.classList.toggle("hl", item.highlight);
      item.update(motion, isNew);
      if (isNew && motion) gsap.fromTo(item.extra ? [item.root, item.extra] : item.root, { opacity: 0 }, { opacity: 1, duration: FADE_IN, delay: this.#first ? 0 : 0.14, ease: "power1.out" });
      else if (isNew) item.root.style.opacity = "1";
    };

    for (const [name, g] of layout.groups) put(`g:${name}`, () => this.#group(() => this.#current!.groups.get(name)), null);
    for (const e of visual.elements) {
      if (e.type === "box" && layout.boxes.has(e.id)) put(`b:${e.id}`, () => this.#box(e.id, () => this.#current!.boxes.get(e.id)), e.id);
      else if (e.type === "arrow" && layout.arrows.has(e.id)) put(`a:${e.id}`, () => this.#arrow(() => this.#current!.arrows.get(e.id)), e.id);
      else if (e.type === "label" && layout.labels.has(e.id)) put(`l:${e.id}`, () => this.#label(() => this.#current!.labels.get(e.id)), e.id);
      else if (isBlock(e) && layout.blocks.has(e.id)) {
        const key = `${e.type}:${e.id}`;
        put(key, () => this.#block(e.id, stage.narrow), e.id);
      }
    }

    for (const [key, item] of this.#items) {
      if (wanted.has(key) || item.leaving) continue;
      item.leaving = true;
      if (motion) {
        gsap.to(item.extra ? [item.root, item.extra] : item.root, {
          opacity: 0,
          duration: FADE_OUT,
          ease: "power1.in",
          overwrite: true,
          onComplete: () => {
            if (this.#items.get(key) === item) this.#items.delete(key);
            this.#drop(item);
          },
        });
      } else {
        this.#items.delete(key);
        this.#drop(item);
      }
    }
    this.#first = false;
  }

  #current: Layout | null = null;
  #elements = new Map<string, SceneElement>();

  /** Vor render() aufzurufen: worauf sich die Zeichenfunktionen beziehen. */
  prepare(visual: Visual, layout: Layout): void {
    this.#current = layout;
    this.#elements = new Map(visual.elements.map((e) => [e.id, e]));
  }

  #moving(root: SVGGElement, kind: string, read: () => Rect | undefined, draw: (pos: Rect) => void): RectItem {
    const pos: Rect = { x: 0, y: 0, w: 0, h: 0 };
    const item: RectItem = {
      root,
      kind,
      pos,
      highlight: false,
      leaving: false,
      update: (animate, isNew) => {
        const r = read();
        if (!r) return;
        const to = { x: r.x, y: r.y, w: r.w, h: r.h };
        gsap.killTweensOf(pos);
        if (animate && !isNew) gsap.to(pos, { ...to, duration: MOVE, ease: "power2.inOut", onUpdate: () => draw(pos) });
        else Object.assign(pos, to);
        draw(pos);
      },
    };
    return item;
  }

  #group(read: () => (Rect & { title: string[] }) | undefined): Item {
    const root = svg("g", { class: "group" }, this.#layers.groups);
    const rect = svg("rect", { rx: 12 }, root);
    // Der Titel liegt über den Pfeilen, damit er lesbar bleibt.
    const top = svg("g", { class: "group-title" }, this.#layers.labels);
    const title = svg("text", { class: "t-group" }, top);
    const item = this.#moving(root, "group", read, (p) => {
      for (const [k, v] of [["x", p.x], ["y", p.y], ["width", p.w], ["height", p.h]] as const) rect.setAttribute(k, String(v));
      setLines(title, read()?.title ?? [], p.x + 14, p.y + 8, "group");
    });
    item.extra = top;
    return item;
  }

  #box(id: string, read: () => TextRect | undefined): Item {
    const root = svg("g", { class: "box" }, this.#layers.nodes);
    const rect = svg("rect", { rx: 9 }, root);
    const text = svg("text", { class: "t-box", "text-anchor": "middle" }, root);
    let icon: SVGGElement | null = null;
    return this.#moving(root, "box", read, (p) => {
      const el = this.#elements.get(id);
      const box = el?.type === "box" ? el : null;
      for (const t of ["good", "bad", "warn", "info"]) root.classList.toggle(`tone-${t}`, box?.tone === t);
      if ((icon?.dataset.name ?? "") !== (box?.icon ?? "")) {
        icon?.remove();
        icon = box?.icon ? iconNode(box.icon, root) : null;
      }
      for (const [k, v] of [["x", p.x], ["y", p.y], ["width", p.w], ["height", p.h]] as const) rect.setAttribute(k, String(v));
      const lines = read()?.lines ?? [];
      let cx = p.x + p.w / 2;
      if (icon) {
        // Symbol und Text gemeinsam mittig.
        const textW = Math.max(0, ...lines.map((l) => this.metrics.text(l, "box")));
        const left = p.x + (p.w - ICON_W - textW) / 2;
        placeIcon(icon, left, p.y + (p.h - ICON_SIZE) / 2);
        cx = left + ICON_W + textW / 2;
      }
      setLines(text, lines, cx, p.y + (p.h - lines.length * LINE.box) / 2, "box");
    });
  }

  #label(read: () => TextRect | undefined): Item {
    const root = svg("g", { class: "label" }, this.#layers.labels);
    const text = svg("text", { class: "t-label", "text-anchor": "middle" }, root);
    return this.#moving(root, "label", read, (p) => setLines(text, read()?.lines ?? [], p.x + p.w / 2, p.y, "label"));
  }

  #block(id: string, narrow: boolean): Item {
    const el = this.#elements.get(id)!;
    const read = () => this.#current!.blocks.get(id);
    if (el.type === "formula") {
      const root = svg("g", { class: "formula-block" }, this.#layers.nodes);
      const rect = svg("rect", { rx: 9 }, root);
      const fo = svg("foreignObject", {}, root);
      let shown = "";
      return this.#moving(root, "formula", read, (p) => {
        const now = this.#elements.get(id);
        if (now?.type === "formula" && now.latex !== shown) {
          shown = now.latex;
          fo.replaceChildren(formulaNode(now.latex));
        }
        for (const t of [rect, fo]) for (const [k, v] of [["x", p.x], ["y", p.y], ["width", p.w], ["height", p.h]] as const) t.setAttribute(k, String(v));
      });
    }
    if (el.type === "table") return this.#table(id, read);
    if (el.type === "sequence") return this.#sequence(id, read);
    if (el.type === "plot") return this.#plot(id, read);
    const root = svg("g", { class: "code-block" }, this.#layers.nodes);
    const rect = svg("rect", { rx: 9 }, root);
    const marks = svg("g", {}, root);
    const lang = svg("text", { class: "t-lang", "text-anchor": "end" }, root);
    const text = svg("text", { class: "t-code", "xml:space": "preserve" }, root);
    let shown: SceneElement | null = null;
    let lines: { text: string; source: number }[] = [];
    return this.#moving(root, "code", read, (p) => {
      const now = this.#elements.get(id);
      if (now?.type === "code" && now !== shown) {
        shown = now;
        lines = codeLines(now, codeChars(narrow));
        lang.textContent = now.lang;
        text.replaceChildren(...lines.map((l) => Object.assign(svg("tspan"), { textContent: l.text || " " })));
        const hot = new Set(now.highlightLines ?? []);
        [...text.children].forEach((t, i) => t.classList.toggle("dim", hot.size > 0 && !hot.has(lines[i]!.source)));
        marks.replaceChildren(...lines.flatMap((l, i) => (hot.has(l.source) ? [svg("rect", { class: "mark", "data-i": i, height: LINE.code })] : [])));
      }
      for (const [k, v] of [["x", p.x], ["y", p.y], ["width", p.w], ["height", p.h]] as const) rect.setAttribute(k, String(v));
      const top = p.y + CODE_PAD + 14;
      for (const m of marks.children) {
        m.setAttribute("x", String(p.x + 1.5));
        m.setAttribute("width", String(Math.max(0, p.w - 3)));
        m.setAttribute("y", String(top + Number(m.getAttribute("data-i")) * LINE.code));
      }
      lang.setAttribute("x", String(p.x + p.w - 10));
      lang.setAttribute("y", String(p.y + 17));
      [...text.children].forEach((t, i) => {
        t.setAttribute("x", String(p.x + CODE_PAD));
        t.setAttribute("y", String(top + i * LINE.code + 14.5));
      });
    });
  }

  /**
   * Tabelle: Rahmen, Kopfzeile, Markierungen, Linien, Zellen. Zellen sind einzeln angelegt, damit
   * beim Erweitern nur neue Zellen einblenden und vorhandene ruhig stehen bleiben.
   */
  #table(id: string, read: () => Rect | undefined): Item {
    const root = svg("g", { class: "table-block" }, this.#layers.nodes);
    const bg = svg("rect", { class: "bg", rx: 7 }, root);
    const head = svg("path", { class: "head-bg" }, root);
    const marks = svg("g", { class: "marks" }, root);
    const grid = svg("path", { class: "grid", fill: "none" }, root);
    const rule = svg("path", { class: "rule", fill: "none" }, root);
    const frame = svg("rect", { class: "frame", rx: 7, fill: "none" }, root);
    const texts = new Map<string, SVGTextElement>();
    let built = false;
    return this.#moving(root, "table", read, (p) => {
      const plan = this.#current!.tables.get(id);
      const now = this.#elements.get(id);
      if (!plan || now?.type !== "table") return;
      for (const r of [bg, frame]) for (const [k, v] of [["x", p.x], ["y", p.y], ["width", p.w], ["height", p.h]] as const) r.setAttribute(k, String(v));
      const xs = plan.cols.reduce<number[]>((acc, w) => [...acc, acc.at(-1)! + w], [0]);
      const ys = plan.rows.reduce<number[]>((acc, h) => [...acc, acc.at(-1)! + h], [0]);
      const w = Math.min(p.w, plan.w);
      const h = Math.min(p.h, plan.h);
      const hh = plan.rows[0]!;
      const rad = 7;
      // Kopfzeile mit oben runden Ecken, damit sie nicht über den Rahmen ragt.
      head.setAttribute("d", `M${p.x},${p.y + hh}V${p.y + rad}Q${p.x},${p.y} ${p.x + rad},${p.y}H${p.x + w - rad}Q${p.x + w},${p.y} ${p.x + w},${p.y + rad}V${p.y + hh}Z`);
      rule.setAttribute("d", `M${p.x},${p.y + hh}H${p.x + w}`);
      let d = "";
      for (const y of ys.slice(2, -1)) if (y < h) d += `M${p.x},${p.y + y}H${p.x + w}`;
      for (const x of xs.slice(1, -1)) if (x < w) d += `M${p.x + x},${p.y}V${p.y + h}`;
      grid.setAttribute("d", d);

      const hotRows = new Set(now.highlightRows ?? []);
      const hotCols = new Set(now.highlightColumns ?? []);
      const hotCells = new Set((now.highlightCells ?? []).map(([r, c]) => `${r}:${c}`));
      // Zeile 0 ist die Kopfzeile: Sie leuchtet nur mit, wenn ihre ganze Spalte gemeint ist.
      const hot = (r: number, c: number) => (r > 0 && (hotRows.has(r) || hotCells.has(`${r}:${c + 1}`))) || hotCols.has(c + 1);
      // Ganze Zeilen und Spalten als ein durchgehendes Feld, einzelne Zellen für sich.
      const inset = 1.5;
      const mark = (c0: number, c1: number, r0: number, r1: number) =>
        svg("rect", {
          class: "cell-mark",
          rx: 4,
          x: p.x + xs[c0]! + inset,
          y: p.y + ys[r0]! + inset,
          width: Math.max(0, xs[c1 + 1]! - xs[c0]! - 2 * inset),
          height: Math.max(0, ys[r1 + 1]! - ys[r0]! - 2 * inset),
        });
      const last = plan.rows.length - 1;
      const markRects: SVGRectElement[] = [
        ...[...hotRows].filter((r) => r <= last).map((r) => mark(0, plan.cols.length - 1, r, r)),
        ...[...hotCols].filter((c) => c <= plan.cols.length).map((c) => mark(c - 1, c - 1, 0, last)),
        ...(now.highlightCells ?? []).filter(([r, c]) => r <= last && c <= plan.cols.length && !hotRows.has(r) && !hotCols.has(c)).map(([r, c]) => mark(c - 1, c - 1, r, r)),
      ];
      const seen = new Set<string>();
      plan.cells.forEach((row, r) =>
        row.forEach((lines, c) => {
          const key = `${r}:${c}`;
          seen.add(key);
          const style = r === 0 ? "head" : "cell";
          const lit = hot(r, c);
          let text = texts.get(key);
          if (!text) {
            text = svg("text", { class: `t-${style}` }, root);
            texts.set(key, text);
            // Beim Erweitern blenden nur die neuen Zellen ein.
            if (built && !Renderer.reducedMotion) gsap.fromTo(text, { opacity: 0 }, { opacity: 1, duration: FADE_IN, delay: 0.16, ease: "power1.out" });
          }
          text.classList.toggle("hot", lit);
          setLines(text, lines, p.x + xs[c]! + CELL_PAD_X, p.y + ys[r]! + (plan.rows[r]! - lines.length * LINE[style]) / 2, style);
          text.style.visibility = ys[r]! + plan.rows[r]! <= p.h + 0.5 || p.h >= plan.h ? "" : "hidden";
        }),
      );
      for (const [key, text] of texts) {
        if (seen.has(key)) continue;
        gsap.killTweensOf(text);
        text.remove();
        texts.delete(key);
      }
      marks.replaceChildren(...markRects);
      built = true;
    });
  }

  /**
   * Sequenzdiagramm: Köpfe, gestrichelte Lebenslinien, Nachrichten. Neue Nachrichten wachsen vom
   * Absender zum Empfänger, vorhandene bleiben ruhig stehen.
   */
  #sequence(id: string, read: () => Rect | undefined): Item {
    const root = svg("g", { class: "seq-block" }, this.#layers.nodes);
    const inner = svg("g", {}, root);
    const lifelines = svg("g", { class: "lifelines" }, inner);
    const heads = svg("g", { class: "heads" }, inner);
    const msgs = svg("g", { class: "msgs" }, inner);
    let headKey = "";
    let lastPlan: SequencePlan | null = null;
    let built = false;
    const items: { g: SVGGElement; key: string }[] = [];
    return this.#moving(root, "sequence", read, (p) => {
      const plan = this.#current!.sequences.get(id);
      const now = this.#elements.get(id);
      if (!plan || now?.type !== "sequence") return;
      inner.setAttribute("transform", `translate(${p.x} ${p.y})`);
      const bottom = Math.max(plan.head + 20, p.h - 6);
      // Lebenslinien wachsen mit der (animierten) Höhe.
      [...lifelines.children].forEach((l) => l.setAttribute("y2", String(bottom)));
      if (plan === lastPlan) return;
      lastPlan = plan;

      const key = JSON.stringify([now.participants, plan.cols]);
      if (key !== headKey) {
        headKey = key;
        heads.replaceChildren();
        lifelines.replaceChildren();
        plan.cols.forEach((c, i) => {
          const who = now.participants[i]!;
          svg("line", { x1: c.x, x2: c.x, y1: plan.head, y2: bottom }, lifelines);
          const g = svg("g", { class: "actor" }, heads);
          svg("rect", { x: c.x - c.w / 2, y: 0, width: c.w, height: plan.head, rx: 8 }, g);
          const text = svg("text", { class: "t-box", "text-anchor": "middle" }, g);
          let cx = c.x;
          if (who.icon) {
            const textW = Math.max(0, ...c.lines.map((l) => this.metrics.text(l, "box")));
            const left = c.x - (ICON_W + textW) / 2;
            placeIcon(iconNode(who.icon, g), left, (plan.head - ICON_SIZE) / 2);
            cx = left + ICON_W + textW / 2;
          }
          setLines(text, c.lines, cx, (plan.head - c.lines.length * LINE.box) / 2, "box");
        });
      }

      const hot = new Set(now.highlightMessages ?? []);
      now.messages.forEach((m, i) => {
        const row = plan.rows[i];
        if (!row) return;
        const a = plan.cols[now.participants.findIndex((x) => x.id === m.from)]?.x ?? 0;
        const b = plan.cols[now.participants.findIndex((x) => x.id === m.to)]?.x ?? 0;
        const mkey = `${m.from}>${m.to}:${m.label}:${m.reply ? 1 : 0}`;
        let item = items[i];
        const fresh = !item || item.key !== mkey;
        if (fresh) {
          item?.g.remove();
          item = { g: svg("g", { class: "msg" }, msgs), key: mkey };
          items[i] = item;
        }
        const g = items[i]!.g;
        g.classList.toggle("reply", Boolean(m.reply));
        g.classList.toggle("hot", hot.has(i + 1));
        const self = a === b;
        const pts: Point[] = self
          ? [
              { x: a, y: row.y },
              { x: a + 30, y: row.y },
              { x: a + 30, y: row.y + 18 },
              { x: a + 3, y: row.y + 18 },
            ]
          : [
              { x: a + Math.sign(b - a) * 2, y: row.y },
              { x: b - Math.sign(b - a) * 2, y: row.y },
            ];
        if (fresh) {
          svg("path", { class: "line", fill: "none" }, g);
          svg("path", { class: "head" }, g);
          svg("text", { class: "t-edge" }, g);
        }
        const [line, head, text] = [...g.children] as [SVGPathElement, SVGPathElement, SVGTextElement];
        line.setAttribute("d", rawPath(pts));
        head.setAttribute("d", headPath(pts));
        if (self) {
          text.setAttribute("text-anchor", "start");
          setLines(text, row.lines, a + 38, row.y + 9 - (row.lines.length * LINE.edge) / 2, "edge");
        } else {
          text.setAttribute("text-anchor", "middle");
          setLines(text, row.lines, (a + b) / 2, row.y - row.lines.length * LINE.edge - 3, "edge");
        }
        if (fresh && built && !Renderer.reducedMotion) {
          const length = line.getTotalLength?.() ?? 0;
          const state = { t: 0 };
          const draw = () => {
            line.style.strokeDasharray = `${length}`;
            line.style.strokeDashoffset = `${length * (1 - state.t)}`;
            head.style.opacity = state.t > 0.9 ? String((state.t - 0.9) * 10) : "0";
            text.style.opacity = String(state.t);
          };
          draw();
          gsap.to(state, {
            t: 1,
            duration: 0.5,
            delay: 0.25,
            ease: "power1.inOut",
            onUpdate: draw,
            onComplete: () => {
              line.style.strokeDasharray = "";
              line.style.strokeDashoffset = "";
              head.style.opacity = "";
              text.style.opacity = "";
            },
          });
        }
      });
      for (let i = now.messages.length; i < items.length; i++) items[i]!.g.remove();
      items.length = Math.min(items.length, now.messages.length);
      built = true;
    });
  }

  /** Funktionsgraph: Achsen, Gitter, Kurven (zeichnen sich), Punkte, Legende. */
  #plot(id: string, read: () => Rect | undefined): Item {
    const root = svg("g", { class: "plot-block" }, this.#layers.nodes);
    const inner = svg("g", {}, root);
    const frame = svg("rect", { class: "frame", rx: 8 }, inner);
    const axes = svg("g", { class: "axes" }, inner);
    const curves = svg("g", { class: "curves" }, inner);
    const dots = svg("g", { class: "dots" }, inner);
    const legend = svg("g", { class: "legend" }, inner);
    let lastPlan: PlotPlan | null = null;
    let built = false;
    const drawn: { fn: string; path: SVGPathElement }[] = [];
    return this.#moving(root, "plot", read, (p) => {
      const plan = this.#current!.plots.get(id);
      const now = this.#elements.get(id);
      if (!plan || now?.type !== "plot") return;
      inner.setAttribute("transform", `translate(${p.x} ${p.y})`);
      if (plan === lastPlan) return;
      lastPlan = plan;
      for (const [k, v] of [["x", 0], ["y", 0], ["width", plan.w], ["height", plan.h]] as const) frame.setAttribute(k, String(v));

      const a = plan.area;
      axes.replaceChildren();
      for (const t of plan.xTicks) {
        svg("line", { class: "grid", x1: t.pos, x2: t.pos, y1: a.y, y2: a.y + a.h }, axes);
        Object.assign(svg("text", { class: "t-tick", x: t.pos, y: a.y + a.h + 16, "text-anchor": "middle" }, axes), { textContent: t.text });
      }
      for (const t of plan.yTicks) {
        svg("line", { class: "grid", x1: a.x, x2: a.x + a.w, y1: t.pos, y2: t.pos }, axes);
        Object.assign(svg("text", { class: "t-tick", x: a.x - 6, y: t.pos + 4, "text-anchor": "end" }, axes), { textContent: t.text });
      }
      svg("rect", { class: "area", x: a.x, y: a.y, width: a.w, height: a.h, fill: "none" }, axes);
      if (plan.zeroY !== null) svg("line", { class: "axis", x1: a.x, x2: a.x + a.w, y1: plan.zeroY, y2: plan.zeroY }, axes);
      if (plan.zeroX !== null) svg("line", { class: "axis", x1: plan.zeroX, x2: plan.zeroX, y1: a.y, y2: a.y + a.h }, axes);

      plan.curves.forEach((c, i) => {
        const fn = now.curves[i]?.fn ?? "";
        let entry = drawn[i];
        const fresh = !entry || entry.fn !== fn;
        if (fresh) {
          entry?.path.remove();
          entry = { fn, path: svg("path", { class: `curve c${i + 1}`, fill: "none" }, curves) };
          drawn[i] = entry;
        }
        const path = drawn[i]!.path;
        path.setAttribute("d", c.d);
        if (fresh && !Renderer.reducedMotion) {
          const length = path.getTotalLength?.() ?? 0;
          const state = { t: 0 };
          const draw = () => {
            path.style.strokeDasharray = `${length}`;
            path.style.strokeDashoffset = `${length * (1 - state.t)}`;
          };
          draw();
          gsap.to(state, {
            t: 1,
            duration: 1.1,
            delay: built ? 0.2 : 0.35,
            ease: "power1.inOut",
            onUpdate: draw,
            onComplete: () => {
              path.style.strokeDasharray = "";
              path.style.strokeDashoffset = "";
            },
          });
        }
      });
      for (let i = plan.curves.length; i < drawn.length; i++) drawn[i]!.path.remove();
      drawn.length = Math.min(drawn.length, plan.curves.length);

      legend.replaceChildren();
      plan.curves.forEach((c, i) => {
        if (!c.legend) return;
        svg("line", { class: `swatch c${i + 1}`, x1: c.legend.x - 20, x2: c.legend.x - 6, y1: c.legend.y + LINE.label / 2, y2: c.legend.y + LINE.label / 2 }, legend);
        setLines(svg("text", { class: "t-label" }, legend), c.legend.lines, c.legend.x, c.legend.y, "label");
      });

      const before = dots.childElementCount;
      dots.replaceChildren();
      plan.points.forEach((pt) => {
        const g = svg("g", { class: `dot c${pt.curve + 1}` }, dots);
        svg("circle", { cx: pt.x, cy: pt.y, r: 5 }, g);
        if (pt.label) setLines(svg("text", { class: "t-label" }, g), pt.label.lines, pt.label.x, pt.label.y, "label");
      });
      if (!Renderer.reducedMotion && plan.points.length > before) {
        gsap.fromTo([...dots.children].slice(before), { opacity: 0 }, { opacity: 1, duration: FADE_IN, delay: built ? 0.6 : 1.2, ease: "power1.out" });
      }
      built = true;
    });
  }

  #arrow(read: () => ArrowGeometry | undefined): Item {
    const root = svg("g", { class: "arrow" }, this.#layers.arrows);
    const line = svg("path", { class: "line", fill: "none" }, root);
    const head = svg("path", { class: "head" }, root);
    const text = svg("text", { class: "t-edge", "text-anchor": "middle" }, root);
    const state = { t: 1 };
    let shown: Point[] = [];
    let labelAt: Point = { x: 0, y: 0 };
    const item: Item = {
      root,
      kind: "arrow",
      highlight: false,
      leaving: false,
      update: (animate, isNew) => {
        const g = read();
        if (!g) return;
        gsap.killTweensOf(state);
        const final = () => {
          line.setAttribute("d", roundedPath(g.points));
          head.setAttribute("d", headPath(g.points));
          shown = g.points;
        };
        const placeLabel = (p: Point) => {
          labelAt = p;
          setLines(text, g.label?.lines ?? [], p.x, p.y, "edge");
        };
        const labelTo = g.label ? { x: g.label.x + g.label.w / 2, y: g.label.y } : labelAt;
        line.style.strokeDasharray = "";
        line.style.strokeDashoffset = "";
        head.style.opacity = "1";
        if (!animate) {
          final();
          placeLabel(labelTo);
        } else if (isNew) {
          // Der Pfeil wächst vom Start zum Ziel.
          final();
          placeLabel(labelTo);
          const length = line.getTotalLength?.() ?? 0;
          line.style.strokeDasharray = `${length}`;
          head.style.opacity = "0";
          state.t = 0;
          const draw = () => {
            line.style.strokeDashoffset = `${length * (1 - state.t)}`;
            head.style.opacity = state.t > 0.9 ? String((state.t - 0.9) * 10) : "0";
          };
          draw();
          gsap.to(state, {
            t: 1,
            duration: 0.4,
            delay: 0.18,
            ease: "power1.inOut",
            onUpdate: draw,
            onComplete: () => {
              line.style.strokeDasharray = "";
              line.style.strokeDashoffset = "";
              head.style.opacity = "1";
            },
          });
        } else {
          const from = resample(shown, SAMPLES);
          const to = resample(g.points, SAMPLES);
          const labelFrom = labelAt;
          state.t = 0;
          const draw = () => {
            const mix = from.map((p, i) => ({ x: p.x + (to[i]!.x - p.x) * state.t, y: p.y + (to[i]!.y - p.y) * state.t }));
            line.setAttribute("d", rawPath(mix));
            head.setAttribute("d", headPath(mix));
            shown = mix;
            placeLabel({ x: labelFrom.x + (labelTo.x - labelFrom.x) * state.t, y: labelFrom.y + (labelTo.y - labelFrom.y) * state.t });
          };
          draw();
          gsap.to(state, { t: 1, duration: MOVE, ease: "power2.inOut", onUpdate: draw, onComplete: final });
        }
      },
    };
    return item;
  }
}
