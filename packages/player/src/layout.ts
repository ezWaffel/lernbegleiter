/**
 * Berechnet, wo alles steht. Boxen und Pfeile legt elkjs an (layered), Reihen (Arrays), Beschriftungen,
 * Formeln und Code ordnen wir so an, dass sich nichts überlappen kann. Keine festen Koordinaten.
 */
import type { ElkExtendedEdge, ElkNode, ElkPort } from "elkjs/lib/elk-api.js";
import ELK from "elkjs/lib/elk.bundled.js";
import { compileExpression } from "./mathexpr.js";
import type { ArrowElement, BoxElement, CodeElement, FormulaElement, LabelElement, PlotElement, SequenceElement, Step, TableElement, Visual } from "./types.js";

export type TextStyle = "box" | "label" | "edge" | "group" | "code" | "cell" | "head";
export interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  w: number;
  h: number;
}
export interface TextRect extends Rect {
  lines: string[];
}
export interface ArrowGeometry {
  points: Point[];
  label: TextRect | null;
}
/** Innere Aufteilung einer Tabelle, relativ zu ihrer linken oberen Ecke. Zeile 0 ist die Kopfzeile. */
export interface TablePlan {
  w: number;
  h: number;
  /** Breite jeder Spalte. */
  cols: number[];
  /** Höhe jeder Zeile, zuerst die Kopfzeile. */
  rows: number[];
  /** Umbrochene Zeilen jeder Zelle: cells[zeile][spalte]. */
  cells: string[][][];
}
/** Sequenzdiagramm, relativ zur linken oberen Ecke. */
export interface SequencePlan {
  w: number;
  h: number;
  /** Höhe der Kopf-Boxen. */
  head: number;
  /** Je Beteiligtem: Mitte, Breite der Kopf-Box, umbrochener Name. */
  cols: { x: number; w: number; lines: string[] }[];
  /** Je Nachricht: Höhe der Pfeillinie, umbrochene Beschriftung und deren Breite. */
  rows: { y: number; lines: string[]; labelW: number }[];
}
/** Funktionsgraph, relativ zur linken oberen Ecke. */
export interface PlotPlan {
  w: number;
  h: number;
  /** Die Zeichenfläche innerhalb der Achsen. */
  area: Rect;
  xTicks: { pos: number; text: string }[];
  yTicks: { pos: number; text: string }[];
  /** Wo die Achsen x = 0 und y = 0 liegen, falls sichtbar. */
  zeroX: number | null;
  zeroY: number | null;
  curves: { d: string; legend: TextRect | null }[];
  points: { x: number; y: number; curve: number; label: TextRect | null }[];
}
export interface Layout {
  boxes: Map<string, TextRect>;
  groups: Map<string, Rect & { title: string[] }>;
  arrows: Map<string, ArrowGeometry>;
  labels: Map<string, TextRect>;
  blocks: Map<string, TextRect>;
  tables: Map<string, TablePlan>;
  sequences: Map<string, SequencePlan>;
  plots: Map<string, PlotPlan>;
  width: number;
  height: number;
}

export interface Metrics {
  text(text: string, style: TextStyle): number;
  formula(latex: string): { w: number; h: number };
}

export type Direction = "RIGHT" | "DOWN";
export type Panel = "below" | "right";
export interface LayoutOptions {
  direction: Direction;
  panel: Panel;
  narrow: boolean;
  /** Gruppen, deren Boxen als Reihe nebeneinander stehen (Arrays, Listen). */
  rows: ReadonlySet<string>;
}

export const LINE: Record<TextStyle, number> = { box: 20, label: 17, edge: 17, group: 17, code: 20, cell: 19, head: 19 };
const BOX_PAD_X = 16;
const BOX_PAD_Y = 13;
const GROUP_PAD = 14;
const GAP = 24;
export const CODE_PAD = 14;
export const CELL_PAD_X = 12;
export const CELL_PAD_Y = 7;
/** Platz für ein Symbol links in einer Box: 18 px Symbol und 8 px Abstand. */
export const ICON_W = 26;
export const ICON_SIZE = 18;

const elk = new ELK();

/** Bricht Text in Zeilen um. Zu lange Wörter werden geteilt, zu viele Zeilen gekürzt. */
export function wrapText(text: string, maxWidth: number, style: TextStyle, m: Metrics, maxLines = 4): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (let word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (m.text(joined, style) <= maxWidth) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      while (m.text(word, style) > maxWidth && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && m.text(word.slice(0, n), style) > maxWidth) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    if (line) lines.push(line);
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1]!;
    while (last.length > 1 && m.text(`${last}…`, style) > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }
  return lines.length ? lines : [""];
}

const widest = (lines: string[], style: TextStyle, m: Metrics) => Math.ceil(Math.max(0, ...lines.map((l) => m.text(l, style))));

function textBox(text: string, maxWidth: number, style: TextStyle, m: Metrics, maxLines = 4): TextRect {
  const lines = wrapText(text, maxWidth, style, m, maxLines);
  return { x: 0, y: 0, w: widest(lines, style, m), h: lines.length * LINE[style], lines };
}

/** Code wird nur an der Zeichenbreite umbrochen, Einrückungen bleiben. Merkt sich die Originalzeile. */
export function codeLines(el: CodeElement, maxChars: number): { text: string; source: number }[] {
  const out: { text: string; source: number }[] = [];
  el.text
    .replace(/\t/g, "  ")
    .split("\n")
    .slice(0, 24)
    .forEach((line, i) => {
      const indent = Math.min(/^ */.exec(line)![0].length + 2, Math.floor(maxChars / 2));
      let rest = line;
      let first = true;
      do {
        const room = first ? maxChars : maxChars - indent;
        let cut = rest.length;
        if (rest.length > room) {
          const space = rest.lastIndexOf(" ", room);
          cut = space > room / 2 ? space + 1 : room;
        }
        out.push({ text: (first ? "" : " ".repeat(indent)) + rest.slice(0, cut), source: i + 1 });
        rest = rest.slice(cut);
        first = false;
      } while (rest);
    });
  return out;
}

export const codeChars = (narrow: boolean): number => (narrow ? 36 : 58);

/**
 * Plant eine Tabelle: Spalten so breit wie ihr Inhalt, zusammen aber nicht breiter als die Bühne.
 * Zu breite Spalten werden gleichmäßig gekappt und ihr Text umbrochen (höchstens 3 Zeilen je Zelle).
 */
export function planTable(t: TableElement, narrow: boolean, m: Metrics): TablePlan {
  const grid = [t.columns, ...t.rows];
  const style = (r: number): TextStyle => (r === 0 ? "head" : "cell");
  const colMax = narrow ? 170 : 240;
  const total = narrow ? 390 : 680;
  const minW = 56;
  const natural = t.columns.map((_, c) =>
    Math.min(colMax, Math.ceil(Math.max(0, ...grid.map((row, r) => m.text(row[c] ?? "", style(r))))) + 2 * CELL_PAD_X),
  );
  let cols = natural.map((w) => Math.max(minW, w));
  if (cols.reduce((a, b) => a + b, 0) > total) {
    // Die breitesten Spalten auf eine gemeinsame Obergrenze kappen, bis alles passt.
    let lo = minW;
    let hi = colMax;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (natural.reduce((a, w) => a + Math.max(minW, Math.min(w, mid)), 0) > total) hi = mid;
      else lo = mid;
    }
    cols = natural.map((w) => Math.floor(Math.max(minW, Math.min(w, lo))));
  }
  const cells = grid.map((row, r) => cols.map((w, c) => wrapText(row[c] ?? "", w - 2 * CELL_PAD_X, style(r), m, 3)));
  const rows = cells.map((row, r) => Math.max(1, ...row.map((lines) => lines.length)) * LINE[style(r)] + 2 * CELL_PAD_Y);
  return { w: cols.reduce((a, b) => a + b, 0), h: rows.reduce((a, b) => a + b, 0), cols, rows, cells };
}

/**
 * Welche Gruppen sind Reihen? Über die ganze Szene entschieden, damit nichts mittendrin umspringt:
 * kurze Beschriftungen (Array-Zellen) oder Gruppen, an deren Boxen nie ein Pfeil hängt.
 */
export function findRows(steps: readonly Step[]): Set<string> {
  const members = new Map<string, { ids: Set<string>; short: boolean }>();
  const touched = new Set<string>();
  for (const step of steps) {
    for (const e of step.show ?? []) {
      if (e.type === "box" && e.group) {
        const g = members.get(e.group) ?? { ids: new Set<string>(), short: true };
        g.ids.add(e.id);
        if (e.label.length > 8) g.short = false;
        members.set(e.group, g);
      } else if (e.type === "arrow") {
        touched.add(e.from);
        touched.add(e.to);
      }
    }
  }
  const rows = new Set<string>();
  for (const [name, g] of members) {
    if (g.short || ![...g.ids].some((id) => touched.has(id))) rows.add(name);
  }
  return rows;
}

interface RowPlan {
  name: string;
  w: number;
  h: number;
  title: string[];
  cells: Map<string, TextRect>;
  labels: Map<string, TextRect>;
  arcs: Map<string, ArrowGeometry>;
}

/** Legt eine Reihe an: Titel, Bögen zwischen Zellen, Zellen, Beschriftungen darunter. */
function planRow(name: string, boxes: BoxElement[], arcs: ArrowElement[], labels: { el: LabelElement; box: string }[], groupLabels: LabelElement[], o: LayoutOptions, m: Metrics): RowPlan {
  const cellText = boxes.map((b) => textBox(b.label, 130, "box", m, 3));
  const cw = Math.max(52, ...cellText.map((t, i) => t.w + 24 + (boxes[i]!.icon ? ICON_W : 0)));
  const ch = Math.max(46, ...cellText.map((t) => t.h + 2 * BOX_PAD_Y));
  const gap = 10;
  const limit = o.narrow ? 400 : 760;
  const perLine = Math.max(1, Math.min(boxes.length, Math.floor((limit + gap) / (cw + gap))));
  const rowCount = Math.ceil(boxes.length / perLine);
  const index = new Map(boxes.map((b, i) => [b.id, i]));
  const col = (i: number) => i % perLine;
  const line = (i: number) => Math.floor(i / perLine);

  const title = [name, ...groupLabels.map((l) => l.text)].flatMap((t) => wrapText(t, 260, "group", m, 2));
  const labelBoxes = labels.map((l) => ({ ...l, box2: textBox(l.el.text, 150, "label", m, 3) }));

  let innerW = perLine * cw + (perLine - 1) * gap;
  const needed = Math.max(widest(title, "group", m), ...labelBoxes.map((l) => l.box2.w), 0);
  const shift = Math.max(0, (needed - innerW) / 2);
  innerW = Math.max(innerW, needed);

  const titleH = title.length * LINE.group + 8;
  const cx = (i: number) => GROUP_PAD + shift + col(i) * (cw + gap) + cw / 2;

  // Bögen: je Zeile gestapelt, damit sich Bögen und ihre Texte nicht treffen.
  type Arc = { el: ArrowElement; a: number; b: number; text: TextRect | null; level: number; line: number };
  const planned: Arc[] = arcs.map((el) => ({
    el,
    a: index.get(el.from)!,
    b: index.get(el.to)!,
    text: el.label ? textBox(el.label, 170, "edge", m, 2) : null,
    level: 0,
    line: 0,
  }));
  const arcLevels: number[][] = Array.from({ length: rowCount }, () => []);
  const placedArcs: Arc[] = [];
  for (const arc of planned) {
    if (line(arc.a) !== line(arc.b)) continue;
    arc.line = line(arc.a);
    const span = (x: Arc) => {
      const mid = (cx(x.a) + cx(x.b)) / 2;
      const half = Math.max(Math.abs(cx(x.a) - cx(x.b)) / 2, (x.text?.w ?? 0) / 2) + 8;
      return [mid - half, mid + half] as const;
    };
    const [l, r] = span(arc);
    while (placedArcs.some((p) => p.line === arc.line && p.level === arc.level && span(p)[0] < r && l < span(p)[1])) arc.level++;
    placedArcs.push(arc);
    const h = 24 + (arc.text ? arc.text.h + 2 : 0);
    arcLevels[arc.line]![arc.level] = Math.max(arcLevels[arc.line]![arc.level] ?? 0, h);
  }

  // Beschriftungen unter den Zellen: ebenfalls gestapelt.
  const placedLabels: { id: string; x: number; line: number; level: number; box: TextRect }[] = [];
  const labelLevels: number[][] = Array.from({ length: rowCount }, () => []);
  for (const l of labelBoxes) {
    const i = index.get(l.box)!;
    const x = Math.min(Math.max(cx(i) - l.box2.w / 2, GROUP_PAD), GROUP_PAD + innerW - l.box2.w);
    let level = 0;
    const hit = (lv: number) => placedLabels.some((p) => p.line === line(i) && p.level === lv && p.x < x + l.box2.w + 10 && x < p.x + p.box.w + 10);
    while (hit(level)) level++;
    placedLabels.push({ id: l.el.id, x, line: line(i), level, box: l.box2 });
    labelLevels[line(i)]![level] = Math.max(labelLevels[line(i)]![level] ?? 0, l.box2.h);
  }

  const sum = (a: number[]) => a.reduce((s, v) => s + (v ?? 0), 0);
  const cellTop: number[] = [];
  let y = titleH + 10;
  for (let r = 0; r < rowCount; r++) {
    y += sum(arcLevels[r]!);
    cellTop[r] = y;
    y += ch + labelLevels[r]!.reduce((s, v) => s + v + 5, 0);
    if (r < rowCount - 1) y += 14;
  }
  const h = y + GROUP_PAD;

  const cells = new Map<string, TextRect>();
  boxes.forEach((b, i) => cells.set(b.id, { x: cx(i) - cw / 2, y: cellTop[line(i)]!, w: cw, h: ch, lines: cellText[i]!.lines }));

  const labelOut = new Map<string, TextRect>();
  for (const p of placedLabels) {
    const above = labelLevels[p.line]!.slice(0, p.level).reduce((s, v) => s + v + 5, 0);
    labelOut.set(p.id, { ...p.box, x: p.x, y: cellTop[p.line]! + ch + 5 + above });
  }

  const arcOut = new Map<string, ArrowGeometry>();
  for (const arc of planned) {
    const top = cellTop[line(arc.a)]!;
    if (line(arc.a) !== line(arc.b)) {
      const down = line(arc.b) > line(arc.a);
      arcOut.set(arc.el.id, {
        points: [
          { x: cx(arc.a), y: cellTop[line(arc.a)]! + (down ? ch : 0) },
          { x: cx(arc.b), y: cellTop[line(arc.b)]! + (down ? 0 : ch) },
        ],
        label: null,
      });
      continue;
    }
    const lower = sum(arcLevels[arc.line]!.slice(0, arc.level));
    const bar = top - lower - 20;
    // Der Text weicht den Beinen höherer Bögen aus, die hier durchlaufen.
    const legs = placedArcs.filter((p) => p.line === arc.line && p.level > arc.level).flatMap((p) => [cx(p.a), cx(p.b)]);
    const labelX = (w: number): number => {
      const mid = (cx(arc.a) + cx(arc.b)) / 2;
      const reach = Math.abs(cx(arc.a) - cx(arc.b)) / 2 + w / 2;
      const clamp = (x: number) => Math.min(Math.max(x, w / 2 + 2), Math.max(w / 2 + 2, innerW + 2 * GROUP_PAD - w / 2 - 2));
      const free = (x: number) => legs.every((l) => Math.abs(l - x) > w / 2 + 9);
      for (let d = 0; d <= reach; d += 6) for (const x of [clamp(mid - d), clamp(mid + d)]) if (free(x)) return x;
      return clamp(mid);
    };
    const off = (arc.b > arc.a ? 1 : -1) * Math.min(6, cw / 6);
    arcOut.set(arc.el.id, {
      points: [
        { x: cx(arc.a) + off, y: top },
        { x: cx(arc.a) + off, y: bar },
        { x: cx(arc.b) - off, y: bar },
        { x: cx(arc.b) - off, y: top },
      ],
      label: arc.text ? { ...arc.text, x: labelX(arc.text.w) - arc.text.w / 2, y: bar - arc.text.h - 3 } : null,
    });
  }
  return { name, w: innerW + 2 * GROUP_PAD, h, title, cells, labels: labelOut, arcs: arcOut };
}

const isBox = (e: { type: string }): e is BoxElement => e.type === "box";
type BlockElement = FormulaElement | CodeElement | TableElement | SequenceElement | PlotElement;
const BLOCK_TYPES = new Set(["formula", "code", "table", "sequence", "plot"]);
/** Formeln, Code, Tabellen, Sequenzdiagramme und Graphen: feste Blöcke, die nicht elk umbricht. */
export const isBlock = (e: { type: string }): e is BlockElement => BLOCK_TYPES.has(e.type);

const emptyLayout = (): Layout => ({
  boxes: new Map(),
  groups: new Map(),
  arrows: new Map(),
  labels: new Map(),
  blocks: new Map(),
  tables: new Map(),
  sequences: new Map(),
  plots: new Map(),
  width: 0,
  height: 0,
});

/**
 * Plant ein Sequenzdiagramm. Die Spalten stehen so weit auseinander, dass jede Beschriftung über
 * ihren Pfeil passt; eine Nachricht an sich selbst bekommt rechts eine Schleife.
 */
export function planSequence(el: SequenceElement, narrow: boolean, m: Metrics): SequencePlan {
  const index = new Map(el.participants.map((p, i) => [p.id, i]));
  const heads = el.participants.map((p) => {
    const t = textBox(p.label, narrow ? 92 : 124, "box", m, 2);
    return { w: Math.max(narrow ? 64 : 76, t.w + 2 * 12 + (p.icon ? ICON_W : 0)), lines: t.lines, h: Math.max(t.h, p.icon ? ICON_SIZE : 0) };
  });
  const head = Math.max(...heads.map((h) => h.h)) + 2 * 10;
  const msgs = el.messages.map((msg) => {
    const t = textBox(msg.label || " ", narrow ? 128 : 184, "edge", m, 2);
    return { a: index.get(msg.from) ?? 0, b: index.get(msg.to) ?? 0, t: msg.label ? t : { ...t, w: 0, lines: [] } };
  });
  const n = heads.length;
  // Abstand der Mitten benachbarter Spalten.
  const gaps = heads.slice(1).map((h, i) => Math.max(narrow ? 84 : 132, heads[i]!.w / 2 + h.w / 2 + 20));
  const loop = 30;
  let extraRight = 0;
  for (const g of msgs) {
    if (g.a === g.b) {
      const need = loop + g.t.w + 18;
      if (g.a < n - 1) gaps[g.a] = Math.max(gaps[g.a]!, need + heads[g.a + 1]!.w / 2);
      else extraRight = Math.max(extraRight, need - heads[g.a]!.w / 2);
      continue;
    }
    const lo = Math.min(g.a, g.b);
    const hi = Math.max(g.a, g.b);
    const have = gaps.slice(lo, hi).reduce((a, b) => a + b, 0);
    const need = g.t.w + 28;
    if (have < need) for (let i = lo; i < hi; i++) gaps[i]! += (need - have) / (hi - lo);
  }
  const cols: SequencePlan["cols"] = [];
  let x = heads[0]!.w / 2;
  heads.forEach((h, i) => {
    if (i > 0) x += gaps[i - 1]!;
    cols.push({ x, w: h.w, lines: h.lines });
  });
  const rows: SequencePlan["rows"] = [];
  let y = head + 16;
  for (const g of msgs) {
    const lh = Math.max(g.t.h, LINE.edge);
    y += lh + 6;
    rows.push({ y, lines: g.t.lines, labelW: g.t.w });
    y += g.a === g.b ? 30 : 14;
  }
  const w = cols.at(-1)!.x + Math.max(heads.at(-1)!.w / 2, extraRight + heads.at(-1)!.w / 2);
  return { w: Math.ceil(w), h: Math.ceil(Math.max(y + 12, head + 60)), head, cols, rows };
}

/** Schöne Schrittweite für Achsen: 1, 2 oder 5 mal eine Zehnerpotenz. */
function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count);
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}

/** Zahl für die Achse: deutsches Komma, echtes Minuszeichen, höchstens 3 Nachkommastellen. */
export function axisNumber(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return (Object.is(r, -0) ? 0 : r).toLocaleString("de-DE", { maximumFractionDigits: 3, useGrouping: false }).replace("-", "−");
}

/**
 * Plant einen Funktionsgraphen: Bereich, Achsen, Kurven als Pfad und die Punkte.
 * Ohne y-Bereich wird er aus den Funktionswerten gewählt, Ausreißer (Polstellen) zählen nicht mit.
 */
export function planPlot(el: PlotElement, narrow: boolean, m: Metrics): PlotPlan {
  const fns = el.curves.map((c) => {
    try {
      return compileExpression(c.fn);
    } catch {
      return () => NaN;
    }
  });
  const [x0, x1] = el.x;
  const SAMPLES = 240;
  const xs = Array.from({ length: SAMPLES + 1 }, (_, i) => x0 + ((x1 - x0) * i) / SAMPLES);
  const values = fns.map((f) => xs.map((x) => f(x)));
  const pointY = (p: NonNullable<PlotElement["points"]>[number]) => p.y ?? fns[(p.curve ?? 1) - 1]?.(p.x) ?? NaN;

  let y0: number;
  let y1: number;
  if (el.y) [y0, y1] = el.y;
  else {
    const all = values
      .flat()
      .concat((el.points ?? []).map(pointY))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (!all.length) [y0, y1] = [-1, 1];
    else {
      const q = (f: number) => all[Math.min(all.length - 1, Math.max(0, Math.round(f * (all.length - 1))))]!;
      y0 = q(0.02);
      y1 = q(0.98);
      if (y1 - y0 < 1e-9) {
        y0 -= 1;
        y1 += 1;
      }
      // Die x-Achse mit ins Bild nehmen, wenn sie nah genug ist.
      if (y0 > 0 && y0 < (y1 - y0) * 0.6) y0 = 0;
      if (y1 < 0 && -y1 < (y1 - y0) * 0.6) y1 = 0;
      const pad = (y1 - y0) * 0.08;
      y0 -= pad;
      y1 += pad;
    }
  }

  const legendItems = el.curves.map((c) => (c.label ? textBox(c.label, 150, "label", m, 1) : null));
  const legendH = legendItems.some(Boolean) ? LINE.label + 10 : 0;
  const w = narrow ? 340 : 440;
  const h = (narrow ? 220 : 260) + legendH;
  const yStep = niceStep(y1 - y0, 5);
  const xStep = niceStep(x1 - x0, narrow ? 5 : 8);
  const yTickVals: number[] = [];
  for (let v = Math.ceil(y0 / yStep) * yStep; v <= y1 + 1e-9; v += yStep) yTickVals.push(v);
  const left = Math.ceil(Math.max(0, ...yTickVals.map((v) => m.text(axisNumber(v), "label")))) + 12;
  const area: Rect = { x: left, y: legendH + 8, w: w - left - 12, h: h - legendH - 8 - 24 };
  const px = (x: number) => area.x + ((x - x0) / (x1 - x0)) * area.w;
  const py = (y: number) => area.y + area.h - ((y - y0) / (y1 - y0)) * area.h;

  const xTicks: PlotPlan["xTicks"] = [];
  for (let v = Math.ceil(x0 / xStep) * xStep; v <= x1 + 1e-9; v += xStep) xTicks.push({ pos: px(v), text: axisNumber(v) });
  const yTicks = yTickVals.map((v) => ({ pos: py(v), text: axisNumber(v) }));

  // Kurven: nur das Stück innerhalb der Fläche, an den Rändern sauber abgeschnitten.
  const inside = (y: number) => y >= y0 && y <= y1;
  const curves = values.map((ys, ci) => {
    let d = "";
    let open = false;
    const at = (x: number, y: number) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`;
    for (let i = 0; i < xs.length; i++) {
      const y = ys[i]!;
      const prevY = ys[i - 1];
      if (!Number.isFinite(y)) {
        open = false;
        continue;
      }
      if (inside(y)) {
        if (!open) {
          // Von außen herein: am Rand beginnen.
          if (prevY !== undefined && Number.isFinite(prevY) && !inside(prevY)) {
            const edge = prevY > y1 ? y1 : y0;
            const t = (edge - prevY) / (y - prevY);
            d += `M${at(xs[i - 1]! + (xs[i]! - xs[i - 1]!) * t, edge)}L${at(xs[i]!, y)}`;
          } else d += `M${at(xs[i]!, y)}`;
          open = true;
        } else d += `L${at(xs[i]!, y)}`;
      } else if (open && prevY !== undefined) {
        // Nach außen: bis zum Rand zeichnen.
        const edge = y > y1 ? y1 : y0;
        const t = (edge - prevY) / (y - prevY);
        d += `L${at(xs[i - 1]! + (xs[i]! - xs[i - 1]!) * t, edge)}`;
        open = false;
      }
    }
    return { d, legend: legendItems[ci] ?? null };
  });
  // Legende oben links, nebeneinander.
  let lx = area.x;
  for (const c of curves) {
    if (!c.legend) continue;
    c.legend = { ...c.legend, x: lx + 22, y: 4 };
    lx += c.legend.w + 22 + 18;
  }

  const points: PlotPlan["points"] = [];
  const taken: Rect[] = [];
  for (const p of el.points ?? []) {
    const y = pointY(p);
    if (!Number.isFinite(y) || p.x < x0 || p.x > x1 || y < y0 || y > y1) continue;
    const cx = px(p.x);
    const cy = py(y);
    let label: TextRect | null = null;
    if (p.label) {
      const t = textBox(p.label, 120, "label", m, 2);
      // Auf die Seite, auf der die Kurve nicht verläuft: steigt sie, nach links oben, sonst nach rechts oben.
      const f = p.y === undefined ? fns[(p.curve ?? 1) - 1] : undefined;
      const dx = (x1 - x0) / 200;
      const rising = f ? f(p.x + dx) - f(p.x - dx) > 0 : false;
      // Vier Plätze um den Punkt, der freie Platz zuerst; belegte (von anderen Beschriftungen) werden übersprungen.
      const left = cx - 8 - t.w;
      const right = cx + 8;
      const up = cy - t.h - 6;
      const down = cy + 8;
      const spots = rising
        ? [[left, up], [right, down], [right, up], [left, down]]
        : [[right, up], [left, down], [left, up], [right, down]];
      const clampX = (x: number) => Math.min(Math.max(x, area.x + 2), area.x + area.w - t.w - 2);
      const clampY = (y: number) => Math.min(Math.max(y, area.y + 2), area.y + area.h - t.h - 2);
      const free = (r: Rect) => taken.every((o) => r.x + r.w + 4 <= o.x || o.x + o.w + 4 <= r.x || r.y + r.h + 2 <= o.y || o.y + o.h + 2 <= r.y);
      const candidates = spots.map(([x, y]) => ({ ...t, x: clampX(x!), y: clampY(y!) }));
      label = candidates.find(free) ?? candidates[0]!;
      taken.push(label);
    }
    points.push({ x: cx, y: cy, curve: (p.curve ?? 1) - 1, label });
  }
  return {
    w,
    h,
    area,
    xTicks,
    yTicks,
    zeroX: x0 <= 0 && x1 >= 0 ? px(0) : null,
    zeroY: y0 <= 0 && y1 >= 0 ? py(0) : null,
    curves,
    points,
  };
}

export async function layoutVisual(visual: Visual, o: LayoutOptions, m: Metrics): Promise<Layout> {
  const out: Layout = emptyLayout();
  // Im schmalen Fenster lieber höher als breiter.
  const labelWidth = o.narrow ? 104 : 160;
  const edgeWidth = o.narrow ? 112 : 150;
  const byId = new Map(visual.elements.map((e) => [e.id, e]));
  const boxes = visual.elements.filter(isBox);
  const arrows = visual.elements.filter((e): e is ArrowElement => e.type === "arrow" && e.from !== e.to);
  const labels = visual.elements.filter((e): e is LabelElement => e.type === "label");
  const blocks = visual.elements.filter((e): e is BlockElement => isBlock(e));
  const groupNames = [...new Set(boxes.flatMap((b) => (b.group ? [b.group] : [])))];

  /** Eine Beschriftung an einer Beschriftung hängt letztlich an deren Bezugselement. */
  const anchor = (l: LabelElement): string => {
    let ref = l.near;
    for (let i = 0; i < 20; i++) {
      const e = byId.get(ref);
      if (e?.type !== "label") break;
      ref = e.near;
    }
    return ref;
  };
  const labelsAt = new Map<string, LabelElement[]>();
  for (const l of labels) {
    const ref = anchor(l);
    labelsAt.set(ref, [...(labelsAt.get(ref) ?? []), l]);
  }

  const blockSize = new Map<string, TextRect>();
  for (const b of blocks) {
    if (b.type === "formula") {
      const { w, h } = m.formula(b.latex);
      blockSize.set(b.id, { x: 0, y: 0, w, h, lines: [] });
    } else if (b.type === "table") {
      const plan = planTable(b, o.narrow, m);
      out.tables.set(b.id, plan);
      blockSize.set(b.id, { x: 0, y: 0, w: plan.w, h: plan.h, lines: [] });
    } else if (b.type === "sequence") {
      const plan = planSequence(b, o.narrow, m);
      out.sequences.set(b.id, plan);
      blockSize.set(b.id, { x: 0, y: 0, w: plan.w, h: plan.h, lines: [] });
    } else if (b.type === "plot") {
      const plan = planPlot(b, o.narrow, m);
      out.plots.set(b.id, plan);
      blockSize.set(b.id, { x: 0, y: 0, w: plan.w, h: plan.h, lines: [] });
    } else {
      const lines = codeLines(b, codeChars(o.narrow)).map((l) => l.text);
      blockSize.set(b.id, { x: 0, y: 0, w: Math.max(96, widest(lines, "code", m) + 2 * CODE_PAD), h: lines.length * LINE.code + 2 * CODE_PAD + 14, lines });
    }
  }

  // ---- Graph für elk aufbauen ----
  const linked = new Set(arrows.flatMap((a) => [a.from, a.to]));
  const rank = new Map<string, number>();
  const owner = new Map<string, string>(); // Element oder Gruppe -> elk-Knoten
  const rows = new Map<string, RowPlan>();
  const nodes = new Map<string, ElkNode>();
  const top: ElkNode[] = [];
  const labelPlacement = o.direction === "RIGHT" ? "OUTSIDE V_BOTTOM H_CENTER" : "OUTSIDE V_CENTER H_RIGHT";

  const outside = (ref: string) => {
    const list = labelsAt.get(ref) ?? [];
    if (!list.length) return {};
    return {
      labels: list.map((l) => {
        const t = textBox(l.text, labelWidth, "label", m);
        return { id: `l:${l.id}`, text: l.text, width: t.w, height: t.h };
      }),
      layoutOptions: { "elk.nodeLabels.placement": labelPlacement },
    };
  };

  const boxText = new Map<string, TextRect>();
  const groupTitles = new Map<string, string[]>();
  let n = 0;
  for (const e of visual.elements) {
    if (e.type === "box") {
      rank.set(e.id, n);
      if (e.group && !rank.has(e.group)) rank.set(e.group, n);
      n++;
      if (e.group && o.rows.has(e.group)) {
        owner.set(e.id, `row:${e.group}`);
        owner.set(e.group, `row:${e.group}`);
        if (!rows.has(e.group)) {
          const members = boxes.filter((b) => b.group === e.group);
          const ids = new Set(members.map((b) => b.id));
          const plan = planRow(
            e.group,
            members,
            arrows.filter((a) => ids.has(a.from) && ids.has(a.to)),
            members.flatMap((b) => (labelsAt.get(b.id) ?? []).map((el) => ({ el, box: b.id }))),
            labelsAt.get(e.group) ?? [],
            o,
            m,
          );
          rows.set(e.group, plan);
          const node: ElkNode = { id: `row:${e.group}`, width: plan.w, height: plan.h, ports: [], layoutOptions: { "elk.portConstraints": "FIXED_POS" } };
          nodes.set(node.id, node);
          top.push(node);
        }
        continue;
      }
      const t = textBox(e.label, 170, "box", m);
      boxText.set(e.id, t);
      const node: ElkNode = { id: `n:${e.id}`, width: Math.max(64, t.w + 2 * BOX_PAD_X + (e.icon ? ICON_W : 0)), height: Math.max(t.h, e.icon ? ICON_SIZE : 0) + 2 * BOX_PAD_Y, ...outside(e.id) };
      nodes.set(node.id, node);
      owner.set(e.id, node.id);
      if (e.group) {
        const gid = `group:${e.group}`;
        let g = nodes.get(gid);
        if (!g) {
          const title = [e.group, ...(labelsAt.get(e.group) ?? []).map((l) => l.text)].flatMap((x) => wrapText(x, 240, "group", m, 2));
          const th = title.length * LINE.group;
          // Der Rahmen muss mindestens so breit sein wie sein Titel.
          const inner = Math.max(
            ...boxes.filter((x) => x.group === e.group).map((x) => Math.max(64, textBox(x.label, 170, "box", m).w + 2 * BOX_PAD_X + (x.icon ? ICON_W : 0))),
          );
          const side = Math.max(GROUP_PAD + 2, Math.ceil((widest(title, "group", m) + 2 * GROUP_PAD - inner) / 2));
          g = {
            id: gid,
            children: [],
            layoutOptions: { "elk.padding": `[top=${th + 18},left=${side},bottom=${GROUP_PAD + 2},right=${side}]` },
          };
          nodes.set(gid, g);
          owner.set(e.group, gid);
          top.push(g);
          groupTitles.set(e.group, title);
        }
        g.children!.push(node);
      } else top.push(node);
    } else if (isBlock(e) && linked.has(e.id)) {
      rank.set(e.id, n++);
      const size = blockSize.get(e.id)!;
      const node: ElkNode = { id: `n:${e.id}`, width: size.w, height: size.h, ...outside(e.id) };
      nodes.set(node.id, node);
      owner.set(e.id, node.id);
      top.push(node);
    }
  }

  const edges: ElkExtendedEdge[] = [];
  const flipped = new Set<string>();
  for (const a of arrows) {
    const from = owner.get(a.from);
    const to = owner.get(a.to);
    if (!from || !to) continue;
    if (from === to) continue; // innerhalb einer Reihe: schon als Bogen geplant
    // Gruppe <-> eigenes Mitglied: nicht sinnvoll zu zeichnen.
    const member = (g: string, id: string) => byId.get(id)?.type === "box" && (byId.get(id) as BoxElement).group === g;
    if (member(a.from, a.to) || member(a.to, a.from)) continue;
    // Immer vom früher zum später Gezeigten: so springt beim Wechsel der Pfeilrichtung nichts.
    const flip = (rank.get(a.from) ?? 0) > (rank.get(a.to) ?? 0);
    if (flip) flipped.add(a.id);
    const end = (ref: string, nodeId: string): string => {
      const plan = nodeId.startsWith("row:") ? rows.get(nodeId.slice(4)) : undefined;
      const cell = plan?.cells.get(ref);
      if (!plan || !cell) return nodeId;
      const port: ElkPort = { id: `p:${a.id}:${ref}`, x: cell.x + cell.w / 2, y: plan.h, width: 0, height: 0, layoutOptions: { "elk.port.side": "SOUTH" } };
      nodes.get(nodeId)!.ports!.push(port);
      return port.id;
    };
    const s = end(a.from, from);
    const t = end(a.to, to);
    const texts: { id: string; text: string; style: TextStyle }[] = [];
    if (a.label) texts.push({ id: `e:${a.id}`, text: a.label, style: "edge" });
    for (const l of labelsAt.get(a.id) ?? []) texts.push({ id: `l:${l.id}`, text: l.text, style: "label" });
    edges.push({
      id: a.id,
      sources: [flip ? t : s],
      targets: [flip ? s : t],
      labels: texts.map((x) => {
        const box = textBox(x.text, edgeWidth, x.style, m, 3);
        return { id: x.id, text: x.text, width: box.w + 8, height: box.h + 2 };
      }),
    });
  }
  // Boxen einer Reihe ohne eigene Ports dürfen frei angebunden werden.
  for (const node of nodes.values()) if (node.id.startsWith("row:") && !node.ports?.length) delete node.layoutOptions;

  const layoutOptions = {
    "elk.algorithm": "layered",
    "elk.direction": o.direction,
    "elk.hierarchyHandling": "INCLUDE_CHILDREN",
    "elk.json.edgeCoords": "ROOT",
    "elk.edgeRouting": "ORTHOGONAL",
    "elk.padding": "[top=0,left=0,bottom=0,right=0]",
    "elk.spacing.nodeNode": "28",
    "elk.spacing.labelNode": "7",
    "elk.spacing.labelLabel": "4",
    "elk.spacing.edgeLabel": "4",
    "elk.spacing.edgeNode": "18",
    "elk.spacing.edgeEdge": "16",
    "elk.layered.spacing.nodeNodeBetweenLayers": o.narrow ? "36" : "52",
    "elk.layered.spacing.edgeNodeBetweenLayers": "18",
    "elk.layered.spacing.edgeEdgeBetweenLayers": "16",
    "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
    "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    "elk.separateConnectedComponents": "false",
  };

  // Zusammenhängende Teile einzeln anlegen und dann selbst in Zeilen packen, in der Reihenfolge,
  // in der sie gezeigt wurden. So zählen auch Beschriftungen außerhalb der Boxen mit.
  const topOf = new Map<string, string>();
  for (const t of top) {
    topOf.set(t.id, t.id);
    for (const c of t.children ?? []) topOf.set(c.id, t.id);
    for (const p of t.ports ?? []) topOf.set(p.id, t.id);
  }
  const parent = new Map(top.map((t) => [t.id, t.id]));
  const find = (id: string): string => (parent.get(id) === id ? id : find(parent.get(id)!));
  for (const e of edges) parent.set(find(topOf.get(e.sources[0]!)!), find(topOf.get(e.targets[0]!)!));
  const components = new Map<string, { nodes: ElkNode[]; edges: ElkExtendedEdge[] }>();
  for (const t of top) {
    const key = find(t.id);
    const c = components.get(key) ?? { nodes: [], edges: [] };
    c.nodes.push(t);
    components.set(key, c);
  }
  for (const e of edges) components.get(find(topOf.get(e.sources[0]!)!))!.edges.push(e);

  const graphEmpty = top.length === 0;
  const parts: Layout[] = [];
  for (const c of components.values()) {
    const graph: ElkNode = { id: "root", layoutOptions, children: c.nodes, edges: c.edges };
    let result: ElkNode;
    try {
      result = await elk.layout(graph);
    } catch (error) {
      console.warn("[Lernbegleiter] Layout fehlgeschlagen, einfache Anordnung:", error);
      result = simpleGrid(graph, o);
    }
    const part: Layout = emptyLayout();
    const visit = (node: ElkNode, ox: number, oy: number) => {
      for (const n of node.children ?? []) {
        const rect = { x: ox + (n.x ?? 0), y: oy + (n.y ?? 0), w: n.width ?? 0, h: n.height ?? 0 };
        if (n.id.startsWith("row:")) {
          const plan = rows.get(n.id.slice(4))!;
          const at = <T extends Point>(r: T): T => ({ ...r, x: r.x + rect.x, y: r.y + rect.y });
          part.groups.set(plan.name, { ...rect, title: plan.title });
          for (const [id, r] of plan.cells) part.boxes.set(id, at(r));
          for (const [id, r] of plan.labels) part.labels.set(id, at(r));
          for (const [id, g] of plan.arcs) part.arrows.set(id, { points: g.points.map(at), label: g.label ? at(g.label) : null });
        } else if (n.id.startsWith("group:")) {
          part.groups.set(n.id.slice(6), { ...rect, title: groupTitles.get(n.id.slice(6))! });
        } else {
          const id = n.id.slice(2);
          if (byId.get(id)?.type === "box") part.boxes.set(id, { ...rect, lines: boxText.get(id)!.lines });
          else part.blocks.set(id, { ...blockSize.get(id)!, ...rect });
        }
        for (const l of n.labels ?? []) {
          const el = byId.get((l.id ?? "").slice(2));
          if (el?.type !== "label") continue;
          part.labels.set(el.id, { ...textBox(el.text, labelWidth, "label", m), x: rect.x + (l.x ?? 0), y: rect.y + (l.y ?? 0) });
        }
        visit(n, rect.x, rect.y);
      }
    };
    visit(result, 0, 0);

    for (const e of result.edges ?? []) {
      const points: Point[] = [];
      for (const s of (e as ElkExtendedEdge).sections ?? []) points.push(s.startPoint, ...(s.bendPoints ?? []), s.endPoint);
      if (points.length < 2) continue;
      if (flipped.has(e.id)) points.reverse();
      let label: TextRect | null = null;
      for (const l of e.labels ?? []) {
        const id = l.id ?? "";
        const style: TextStyle = id.startsWith("e:") ? "edge" : "label";
        const rect = { ...textBox(l.text ?? "", edgeWidth, style, m, 3), x: (l.x ?? 0) + 4, y: (l.y ?? 0) + 1 };
        if (id.startsWith("e:")) label = rect;
        else part.labels.set(id.slice(2), rect);
      }
      part.arrows.set(e.id, { points: points.map((p) => ({ x: p.x, y: p.y })), label });
    }
    normalize(part);
    parts.push(part);
  }

  const rowWidth = o.narrow ? 400 : 780;
  const gapX = 32;
  const gapY = 30;
  const lines: Layout[][] = [];
  for (const part of parts) {
    const line = lines.at(-1);
    const used = line ? line.reduce((sum, p) => sum + p.width + gapX, 0) : 0;
    if (line && used + part.width <= rowWidth) line.push(part);
    else lines.push([part]);
  }
  const total = Math.max(0, ...lines.map((l) => l.reduce((sum, p) => sum + p.width + gapX, -gapX)));
  let top0 = 0;
  for (const line of lines) {
    const w = line.reduce((sum, p) => sum + p.width + gapX, -gapX);
    // An den Boxen ausrichten, nicht an ihren Beschriftungen.
    const cores = line.map(coreMiddle);
    const above = Math.max(...cores);
    const below = Math.max(...line.map((p, i) => p.height - cores[i]!));
    let x = (total - w) / 2;
    for (const [i, part] of line.entries()) {
      shift(part, x, top0 + above - cores[i]!);
      for (const key of ["boxes", "groups", "arrows", "labels", "blocks"] as const) {
        for (const [id, v] of part[key]) (out[key] as Map<string, unknown>).set(id, v);
      }
      x += part.width + gapX;
    }
    top0 += above + below + gapY;
  }

  // Beschriftungen an Bögen innerhalb einer Reihe: hinter der Reihe anhängen.
  const graphBounds = bounds(out);

  // ---- Formeln und Code ohne Pfeile: neben oder unter dem Graphen ----
  const loose = blocks.filter((b) => !owner.has(b.id));
  const left = labels.filter((l) => !out.labels.has(l.id) && !loose.some((b) => b.id === anchor(l)) && !groupNames.includes(anchor(l)));
  const stack: { id: string; kind: "block" | "label"; rect: TextRect; gap: number }[] = [];
  for (const b of loose) {
    stack.push({ id: b.id, kind: "block", rect: blockSize.get(b.id)!, gap: stack.length ? GAP : 0 });
    for (const l of labelsAt.get(b.id) ?? []) stack.push({ id: l.id, kind: "label", rect: textBox(l.text, 240, "label", m), gap: 8 });
  }
  for (const l of left) stack.push({ id: l.id, kind: "label", rect: textBox(l.text, 240, "label", m), gap: 10 });

  if (stack.length) {
    const w = Math.max(...stack.map((s) => s.rect.w));
    const h = stack.reduce((sum, s) => sum + s.gap + s.rect.h, 0);
    const b = graphBounds;
    const beside = o.panel === "right" && !graphEmpty;
    const x0 = graphEmpty ? 0 : beside ? b.x2 + 44 : (b.x1 + b.x2) / 2 - w / 2;
    let y = graphEmpty ? 0 : beside ? (b.y1 + b.y2) / 2 - h / 2 : b.y2 + 30;
    for (const s of stack) {
      y += s.gap;
      const rect = { ...s.rect, x: x0 + (w - s.rect.w) / 2, y };
      if (s.kind === "block") out.blocks.set(s.id, rect);
      else out.labels.set(s.id, rect);
      y += s.rect.h;
    }
  }

  normalize(out);
  return out;
}

/** Senkrechte Mitte der Boxen und Rahmen. */
function coreMiddle(l: Layout): number {
  const rects = [...l.boxes.values(), ...l.groups.values(), ...l.blocks.values()];
  if (!rects.length) return l.height / 2;
  return (Math.min(...rects.map((r) => r.y)) + Math.max(...rects.map((r) => r.y + r.h))) / 2;
}

function shift(l: Layout, dx: number, dy: number): void {
  const move = (p: Point) => {
    p.x += dx;
    p.y += dy;
  };
  for (const map of [l.boxes, l.groups, l.labels, l.blocks]) for (const r of map.values()) move(r);
  for (const a of l.arrows.values()) {
    a.points.forEach(move);
    if (a.label) move(a.label);
  }
}

/** Verschiebt alles so, dass es bei (0,0) beginnt, und merkt sich die Größe. */
function normalize(l: Layout): void {
  const b = bounds(l);
  shift(l, -b.x1, -b.y1);
  l.width = b.x2 - b.x1;
  l.height = b.y2 - b.y1;
}

function bounds(l: Layout): { x1: number; y1: number; x2: number; y2: number } {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  const add = (x: number, y: number, w = 0, h = 0) => {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x + w);
    y2 = Math.max(y2, y + h);
  };
  for (const map of [l.boxes, l.groups, l.labels, l.blocks]) for (const r of map.values()) add(r.x, r.y, r.w, r.h);
  for (const a of l.arrows.values()) {
    for (const p of a.points) add(p.x, p.y);
    if (a.label) add(a.label.x, a.label.y, a.label.w, a.label.h);
  }
  return x1 === Infinity ? { x1: 0, y1: 0, x2: 0, y2: 0 } : { x1, y1, x2, y2 };
}

/** Notlösung, falls elk einen Graphen ablehnt: alles untereinander bzw. nebeneinander. */
function simpleGrid(graph: ElkNode, o: LayoutOptions): ElkNode {
  const at = new Map<string, Rect>();
  let pos = 0;
  const gap = 70;
  const place = (node: ElkNode, x: number, y: number, px = 0, py = 0): void => {
    node.x = x - px;
    node.y = y - py;
    if (node.children?.length) {
      let cy = y + 44;
      let w = 100;
      for (const c of node.children) {
        place(c, x + 16, cy, x, y);
        cy += (c.height ?? 0) + 46;
        w = Math.max(w, (c.width ?? 0) + 32);
      }
      node.width = w;
      node.height = cy - y - 20;
    }
    at.set(node.id, { x, y, w: node.width ?? 0, h: node.height ?? 0 });
    let ly = (node.height ?? 0) + 6;
    for (const l of node.labels ?? []) {
      l.x = ((node.width ?? 0) - (l.width ?? 0)) / 2;
      l.y = ly;
      ly += (l.height ?? 0) + 4;
    }
    for (const p of node.ports ?? []) at.set(p.id, { x: x + (p.x ?? 0), y: y + (p.y ?? 0), w: 0, h: 0 });
  };
  for (const c of graph.children ?? []) {
    place(c, o.direction === "RIGHT" ? pos : 0, o.direction === "RIGHT" ? 0 : pos);
    pos += (o.direction === "RIGHT" ? c.width ?? 0 : c.height ?? 0) + gap + 90;
  }
  for (const e of graph.edges ?? []) {
    const a = at.get(e.sources[0]!);
    const b = at.get(e.targets[0]!);
    if (!a || !b) continue;
    const right = o.direction === "RIGHT";
    const start = right ? { x: a.x + a.w, y: a.y + a.h / 2 } : { x: a.x + a.w / 2, y: a.y + a.h };
    const end = right ? { x: b.x, y: b.y + b.h / 2 } : { x: b.x + b.w / 2, y: b.y };
    e.sections = [{ id: `${e.id}-s`, startPoint: start, endPoint: end }];
    for (const l of e.labels ?? []) {
      l.x = (start.x + end.x) / 2 - (l.width ?? 0) / 2;
      l.y = (start.y + end.y) / 2 - (l.height ?? 0) - 4;
    }
  }
  return graph;
}
