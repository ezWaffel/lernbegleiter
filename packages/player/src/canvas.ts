/**
 * Die Zeichenfläche: Claude setzt Formen mit Koordinaten auf eine feste Fläche (960 × 540) und bewegt sie.
 * Hier steht die reine Logik dazu: Formen und Animationen bereinigen, ausrechnen, was nach jedem Schritt
 * im Bild ist, und auf typische Fehler hinweisen (außerhalb, Überlappungen). Kein DOM, läuft auch in Node.
 */
import { ICON_SHAPES } from "./icons.js";
import { compileExpression, expressionError, PARAM_NAMES, type Fn } from "./mathexpr.js";

export const CANVAS_W = 960;
export const CANVAS_H = 540;
export const MAX_DRAW = 40;
export const MAX_ANIMS = 24;
export const MAX_SHAPES = 160;
export const MAX_CHILDREN = 40;
export const MAX_POINTS_PATH = 120;
export const MAX_LOOPS = 12;

export type Xy = [number, number];
/** Ein Ende einer Linie: ein Punkt oder die ID einer Form (dann sitzt das Ende an ihrem Rand). */
export type End = Xy | string;
export type FillStyle = "none" | "light" | "solid";
export type Enter = "fade" | "draw" | "grow" | "pop" | "none";
export type Ease = "smooth" | "linear" | "in" | "out" | "sine" | "bounce" | "elastic" | "back";
export type ArrowHeads = "none" | "end" | "start" | "both";
export type LabelPos = "top" | "bottom" | "left" | "right" | "top-right" | "top-left" | "bottom-right" | "bottom-left";

export const COLOR_NAMES = ["ink", "gray", "blue", "green", "red", "orange", "yellow", "purple", "teal", "pink", "accent", "paper"] as const;
export type ColorName = (typeof COLOR_NAMES)[number];
export const ENTERS: readonly Enter[] = ["fade", "draw", "grow", "pop", "none"];
export const EASES: readonly Ease[] = ["smooth", "linear", "in", "out", "sine", "bounce", "elastic", "back"];

/** Was alle Formen haben können. */
export interface ShapeBase {
  id: string;
  /** Farbname aus COLOR_NAMES oder "#rrggbb". */
  color?: string;
  fill?: FillStyle;
  /** Linienstärke 0-12. */
  stroke?: number;
  dash?: boolean;
  opacity?: number;
  /** Drehung in Grad, im Uhrzeigersinn (wie in CSS). */
  rotate?: number;
  scale?: number;
  /** Drehpunkt für rotate und scale; ohne Angabe der Mittelpunkt (bei Gruppen der Ursprung x,y). */
  pivot?: Xy;
  /** ID eines Koordinatensystems (axes): Positionen sind dann in dessen Einheiten. */
  in?: string;
  enter?: Enter;
  /** Erscheint erst nach so vielen Sekunden (ab Schrittbeginn bzw. ab dem Satz `sentence`). */
  at?: number;
  /** Erscheint, wenn dieser Satz von say beginnt (ab 1). */
  sentence?: number;
  /** Intern: ID der Gruppe, in der die Form steckt. */
  parent?: string;
  /** Intern: wie weit der Umriss gezeichnet ist (0-1), nach draw/erase. */
  drawn?: number;
}

export interface RectShape extends ShapeBase { type: "rect"; x: number; y: number; w: number; h: number; r?: number; text?: string; textSize?: number }
export interface CircleShape extends ShapeBase { type: "circle"; x: number; y: number; r: number; text?: string; textSize?: number }
export interface EllipseShape extends ShapeBase { type: "ellipse"; x: number; y: number; rx: number; ry: number; text?: string; textSize?: number }
export interface LineShape extends ShapeBase { type: "line"; from: End; to: End; bend?: number; arrow?: ArrowHeads; text?: string; textSize?: number }
export interface PathShape extends ShapeBase { type: "path"; points: Xy[]; closed?: boolean; smooth?: boolean; arrow?: ArrowHeads }
export interface PolygonShape extends ShapeBase { type: "polygon"; points: Xy[]; text?: string; textSize?: number }
export interface ArcShape extends ShapeBase { type: "arc"; x: number; y: number; r: number; start: number; end: number; text?: string; textSize?: number }
export interface TextShape extends ShapeBase { type: "text"; x: number; y: number; text: string; size?: number; align?: "left" | "center" | "right"; bold?: boolean; w?: number; value?: number; decimals?: number }
export interface MathShape extends ShapeBase { type: "math"; x: number; y: number; latex: string; size?: number }
export interface IconShape extends ShapeBase { type: "icon"; x: number; y: number; name: string; size?: number }
export interface CodeShape extends ShapeBase { type: "code"; x: number; y: number; text: string; lang?: string; size?: number; highlightLines?: number[] }
export interface TableShape extends ShapeBase { type: "table"; x: number; y: number; columns: string[]; rows: string[][]; size?: number; highlightRows?: number[]; highlightColumns?: number[]; highlightCells?: [number, number][] }
export interface AxesShape extends ShapeBase { type: "axes"; x: number; y: number; w: number; h: number; xRange: [number, number]; yRange: [number, number]; grid?: boolean; xLabel?: string; yLabel?: string; hidden?: boolean }
export interface CurveShape extends ShapeBase { type: "curve"; in: string; fn: string; params?: Record<string, number>; domain?: [number, number]; text?: string; textSize?: number }
export interface PointShape extends ShapeBase { type: "point"; x: number; y: number; r?: number; text?: string; textSize?: number; labelPos?: LabelPos; on?: string }
export interface SpringShape extends ShapeBase { type: "spring"; from: End; to: End; coils?: number; width?: number }
export interface GroupShape extends ShapeBase { type: "group"; x: number; y: number; children: string[] }

export type Shape =
  | RectShape | CircleShape | EllipseShape | LineShape | PathShape | PolygonShape | ArcShape | TextShape | MathShape
  | IconShape | CodeShape | TableShape | AxesShape | CurveShape | PointShape | SpringShape | GroupShape;
export type ShapeType = Shape["type"];
export const SHAPE_TYPES: readonly ShapeType[] = ["rect", "circle", "ellipse", "line", "path", "polygon", "arc", "text", "math", "icon", "code", "table", "axes", "curve", "point", "spring", "group"];

/** Was Claude in "animate" schreibt (bereinigt). */
export type AnimVerb = "move" | "rotate" | "scale" | "fade" | "color" | "change" | "along" | "swap" | "count" | "draw" | "erase" | "pulse" | "shake" | "stop";
export const ANIM_VERBS: readonly AnimVerb[] = ["move", "rotate", "scale", "fade", "color", "change", "along", "swap", "count", "draw", "erase", "pulse", "shake", "stop"];

export interface Anim {
  target: string[];
  do: AnimVerb;
  /** move: [x,y]; rotate/scale/fade/count: Zahl; color: Farbe; change: Objekt mit Feldern. */
  to?: unknown;
  /** move: [dx,dy]; rotate: Grad. */
  by?: unknown;
  /** along: ID einer Form oder Punkte. */
  path?: string | Xy[];
  /** along: in Bewegungsrichtung drehen. */
  turn?: boolean;
  /** swap: der Tauschpartner. */
  with?: string;
  at?: number;
  sentence?: number;
  duration?: number;
  ease?: Ease;
  loop?: boolean;
  times?: number;
  yoyo?: boolean;
  /** Mehrere Ziele nacheinander, so viele Sekunden versetzt. */
  stagger?: number;
}

/** Eine einzelne, fertig ausgerechnete Bewegung, so wie der Renderer sie abspielt. */
export interface Motion {
  key: string;
  kind: "tween" | "along" | "swap" | "pulse" | "shake" | "stop";
  target: string;
  /** swap: der Partner. */
  other?: string;
  /** Endwerte (absolut). Bei swap: Endwerte des Partners in `otherProps`. */
  props: Record<string, unknown>;
  otherProps?: Record<string, unknown>;
  /** along: der Weg in Koordinaten der Fläche (bzw. der Gruppe des Ziels). */
  path?: Xy[];
  turn?: boolean;
  at: number;
  sentence: number;
  duration: number;
  ease: Ease;
  loop: boolean;
  times: number;
  yoyo: boolean;
}

/** Was der Renderer für einen Schritt braucht. */
export interface CanvasFrame {
  /** Alle Formen zu Beginn des Schritts (nach hide und draw, vor den Animationen), in Zeichenreihenfolge. */
  start: Shape[];
  /** Alle Formen am Ende des Schritts. */
  end: Shape[];
  /** Neu in diesem Schritt: erscheinen mit ihrer enter-Animation. */
  entering: string[];
  /** Neu gezeichnet mit gleicher ID: die vorige Fassung, von der aus sich die Form verwandelt. */
  before: Map<string, Shape>;
  motions: Motion[];
  /** Schleifen aus früheren Schritten, die weiterlaufen. */
  loops: Motion[];
  highlight: string[];
}

type Dict = Record<string, unknown>;
type Warn = (m: string) => void;

const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);

function unpack(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const t = value.trim();
  if (!t.startsWith("[") && !t.startsWith("{")) return value;
  try {
    return JSON.parse(t);
  } catch {
    return value;
  }
}

function str(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

export function num(value: unknown): number | null {
  const v = typeof value === "string" ? Number(value.trim().replace(",", ".")) : value;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Ein Punkt: [x, y], {x, y} oder "x, y". */
export function xy(value: unknown): Xy | null {
  let v = unpack(value);
  if (typeof v === "string" && /^\s*-?[\d.]+\s*[,; ]\s*-?[\d.]+\s*$/.test(v)) v = v.split(/[,; ]+/).filter(Boolean);
  if (Array.isArray(v) && v.length === 2) {
    const a = num(v[0]);
    const b = num(v[1]);
    return a !== null && b !== null ? [a, b] : null;
  }
  if (isDict(v)) {
    const a = num(v.x);
    const b = num(v.y);
    return a !== null && b !== null ? [a, b] : null;
  }
  return null;
}

function points(value: unknown): Xy[] {
  const v = unpack(value);
  if (!Array.isArray(v)) return [];
  // Auch flach: [x1, y1, x2, y2, ...]
  if (v.length >= 4 && v.every((n) => num(n) !== null)) {
    const out: Xy[] = [];
    for (let i = 0; i + 1 < v.length; i += 2) out.push([num(v[i])!, num(v[i + 1])!]);
    return out;
  }
  return v.map(xy).filter((p): p is Xy => p !== null);
}

const COLOR_ALIASES: Record<string, ColorName> = {
  black: "ink", schwarz: "ink", text: "ink", dark: "ink", dunkel: "ink", default: "ink",
  grey: "gray", grau: "gray", silver: "gray",
  blau: "blue", navy: "blue", hellblau: "blue",
  "grün": "green", gruen: "green", lime: "green",
  rot: "red", crimson: "red",
  gelb: "yellow", gold: "yellow", amber: "yellow",
  lila: "purple", violett: "purple", violet: "purple", magenta: "purple",
  "türkis": "teal", tuerkis: "teal", cyan: "teal", petrol: "teal", aqua: "teal",
  rosa: "pink", pink: "pink",
  white: "paper", weiss: "paper", "weiß": "paper", background: "paper", hintergrund: "paper",
  good: "green", gut: "green", richtig: "green", bad: "red", falsch: "red", warn: "orange", warnung: "orange", info: "blue", primary: "accent", akzent: "accent",
};

/** Ein Farbname aus der Palette (Englisch oder Deutsch) oder "#rrggbb", sonst null. */
export function cleanColor(value: unknown, where: string, warn: Warn): string | null {
  const raw = str(value).toLowerCase();
  if (!raw) return null;
  if ((COLOR_NAMES as readonly string[]).includes(raw)) return raw;
  if (Object.hasOwn(COLOR_ALIASES, raw)) return COLOR_ALIASES[raw]!;
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw)) return `#${[...raw.slice(1)].map((c) => c + c).join("")}`;
  warn(`${where}: Farbe "${raw}" gibt es nicht, nehme die Standardfarbe. Erlaubt: ${COLOR_NAMES.join(", ")} oder #rrggbb.`);
  return null;
}

function cleanEnum<T extends string>(value: unknown, allowed: readonly T[], aliases: Record<string, T> = {}): T | null {
  const raw = str(value).toLowerCase();
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  return Object.hasOwn(aliases, raw) ? aliases[raw]! : null;
}

const TYPE_ALIASES: Record<string, ShapeType> = {
  rectangle: "rect", square: "rect", box: "rect", rechteck: "rect", quadrat: "rect", kasten: "rect",
  kreis: "circle", dot: "point", punkt: "point", ellipse: "ellipse", oval: "ellipse",
  arrow: "line", pfeil: "line", linie: "line", strecke: "line", segment: "line", connector: "line",
  polyline: "path", weg: "path", pfad: "path",
  triangle: "polygon", dreieck: "polygon", vieleck: "polygon",
  angle: "arc", winkel: "arc", bogen: "arc", sector: "arc", sektor: "arc",
  label: "text", textbox: "text", beschriftung: "text", formula: "math", latex: "math", formel: "math",
  symbol: "icon", koordinatensystem: "axes", coordinates: "axes", grid: "axes", achsen: "axes",
  function: "curve", graph: "curve", funktion: "curve", kurve: "curve", feder: "spring", gruppe: "group", tabelle: "table",
};

const LABEL_POS: readonly LabelPos[] = ["top", "bottom", "left", "right", "top-right", "top-left", "bottom-right", "bottom-left"];

function end(value: unknown): End | null {
  const p = xy(value);
  if (p) return p;
  const s = str(value);
  return s ? s : null;
}

/**
 * Prüft eine Form. Gruppen werden flach gemacht: Die Kinder kommen in `out` hinter die Gruppe.
 * Unbrauchbares fällt mit Warnung weg.
 */
export function cleanShape(raw: unknown, where: string, warn: Warn, out: Shape[] = [], depth = 0, parent?: string): Shape[] {
  const el = unpack(raw);
  if (!isDict(el)) {
    warn(`${where}: Form ist kein Objekt, übersprungen.`);
    return out;
  }
  const rawType = str(el.type).toLowerCase();
  const type = (SHAPE_TYPES as readonly string[]).includes(rawType) ? (rawType as ShapeType) : Object.hasOwn(TYPE_ALIASES, rawType) ? TYPE_ALIASES[rawType]! : null;
  const id = str(el.id);
  if (!type) {
    warn(`${where}: unbekannter Formtyp "${rawType || "(fehlt)"}", übersprungen. Erlaubt: ${SHAPE_TYPES.join(", ")}.`);
    return out;
  }
  if (!id) {
    warn(`${where}: ${type} ohne id, übersprungen.`);
    return out;
  }
  const what = `${where}: ${type} "${id}"`;
  const need = (field: string, v: number | null): v is number => {
    if (v !== null) return true;
    warn(`${what}: "${field}" fehlt oder ist keine Zahl, übersprungen.`);
    return false;
  };
  const base: ShapeBase = { id };
  // Gespeicherte Szenen sind flach: Kinder tragen ihre Gruppe in "parent".
  const flatParent = parent ?? (depth === 0 ? str(el.parent) : "");
  if (flatParent) base.parent = flatParent;
  const drawn = num(el.drawn);
  if (drawn !== null) base.drawn = clamp(drawn, 0, 1);
  const color = cleanColor(el.color, what, warn);
  if (color) base.color = color;
  const fill = el.fill === false ? "none" : el.fill === true ? "light" : cleanEnum<FillStyle>(el.fill, ["none", "light", "solid"], { transparent: "none", leer: "none", hell: "light", voll: "solid", filled: "solid" });
  if (fill) base.fill = fill;
  else if (el.fill !== undefined) {
    // "fill": "blue" heißt: hell gefüllt in dieser Farbe.
    const c = cleanColor(el.fill, what, () => {});
    if (c) {
      base.fill = "light";
      if (!base.color) base.color = c;
    }
  }
  const stroke = num(el.stroke ?? el.strokeWidth ?? el.lineWidth);
  if (stroke !== null) base.stroke = clamp(stroke, 0, 12);
  if (el.dash === true || el.dashed === true || el.dash === "true") base.dash = true;
  const opacity = num(el.opacity);
  if (opacity !== null) base.opacity = clamp(opacity, 0, 1);
  const rotate = num(el.rotate ?? el.rotation ?? el.angle);
  if (rotate !== null && type !== "arc") base.rotate = rotate;
  const scale = num(el.scale);
  if (scale !== null) base.scale = clamp(scale, 0.05, 20);
  const pivot = xy(el.pivot);
  if (pivot) base.pivot = pivot;
  const inAxes = str(el.in ?? el.axes);
  if (inAxes) {
    if (parent) warn(`${what}: "in" geht nicht in einer Gruppe, ignoriert.`);
    else base.in = inAxes;
  }
  const enter = cleanEnum<Enter>(el.enter, ENTERS, { appear: "fade", einblenden: "fade", zeichnen: "draw", wachsen: "grow", scale: "grow", bounce: "pop", sofort: "none", instant: "none" });
  if (enter) base.enter = enter;
  const at = num(el.at ?? el.delay);
  if (at !== null) base.at = clamp(at, 0, 30);
  const sentence = num(el.sentence);
  if (sentence !== null && sentence >= 1) base.sentence = Math.min(20, Math.round(sentence));
  const text = (v: unknown) => str(v).slice(0, 160);
  const withText = <T extends { text?: string; textSize?: number }>(s: T): T => {
    const t = text(el.text ?? el.label);
    if (t) s.text = t;
    const size = num(el.textSize ?? el.fontSize);
    if (size !== null) s.textSize = clamp(size, 8, 72);
    return s;
  };
  const x = num(el.x ?? el.cx);
  const y = num(el.y ?? el.cy);

  switch (type) {
    case "rect": {
      const w = num(el.w ?? el.width);
      const h = num(el.h ?? el.height);
      if (!need("x", x) || !need("y", y) || !need("w", w) || !need("h", h)) return out;
      const s: RectShape = withText<RectShape>({ ...base, type, x, y, w: Math.max(1, w), h: Math.max(1, h) });
      const r = num(el.r ?? el.radius ?? el.rx);
      if (r !== null) s.r = clamp(r, 0, 200);
      out.push(s);
      return out;
    }
    case "circle": {
      const r = num(el.r ?? el.radius);
      if (!need("x", x) || !need("y", y) || !need("r", r)) return out;
      out.push(withText<CircleShape>({ ...base, type, x, y, r: Math.max(0.5, r) }));
      return out;
    }
    case "ellipse": {
      const rx = num(el.rx);
      const ry = num(el.ry);
      if (!need("x", x) || !need("y", y) || !need("rx", rx) || !need("ry", ry)) return out;
      out.push(withText<EllipseShape>({ ...base, type, x, y, rx: Math.max(0.5, rx), ry: Math.max(0.5, ry) }));
      return out;
    }
    case "line": {
      const pts = points(el.points);
      const from = end(el.from ?? el.start) ?? pts[0] ?? null;
      const to = end(el.to ?? el.end) ?? pts.at(-1) ?? null;
      if (!from || !to) {
        warn(`${what}: braucht "from" und "to" (Punkt [x, y] oder ID einer Form), übersprungen.`);
        return out;
      }
      const s: LineShape = withText<LineShape>({ ...base, type, from, to });
      const bend = num(el.bend ?? el.curve);
      if (bend !== null && bend !== 0) s.bend = clamp(bend, -1, 1);
      const arrow = cleanEnum<ArrowHeads>(el.arrow ?? el.head, ["none", "end", "start", "both"], { true: "end", false: "none", yes: "end", ja: "end", nein: "none", beide: "both" });
      if (arrow) s.arrow = arrow;
      else if (rawType === "arrow" || rawType === "pfeil") s.arrow = "end";
      out.push(s);
      return out;
    }
    case "path":
    case "polygon": {
      let pts = points(el.points);
      if (pts.length < 2) {
        warn(`${what}: braucht mindestens 2 Punkte in "points", übersprungen.`);
        return out;
      }
      if (pts.length > MAX_POINTS_PATH) {
        warn(`${what}: mehr als ${MAX_POINTS_PATH} Punkte, der Rest entfällt.`);
        pts = pts.slice(0, MAX_POINTS_PATH);
      }
      if (type === "polygon") {
        out.push(withText<PolygonShape>({ ...base, type, points: pts }));
        return out;
      }
      const s: PathShape = { ...base, type, points: pts };
      if (el.closed === true) s.closed = true;
      if (el.smooth === true) s.smooth = true;
      const arrow = cleanEnum<ArrowHeads>(el.arrow, ["none", "end", "start", "both"], { true: "end", false: "none" });
      if (arrow) s.arrow = arrow;
      out.push(s);
      return out;
    }
    case "arc": {
      const r = num(el.r ?? el.radius) ?? 40;
      const start = num(el.start ?? el.from) ?? 0;
      const stop = num(el.end ?? el.to);
      if (!need("x", x) || !need("y", y) || !need("end", stop)) return out;
      out.push(withText<ArcShape>({ ...base, type, x, y, r: Math.max(1, r), start, end: stop }));
      return out;
    }
    case "text": {
      const value = num(el.value);
      const t = text(el.text ?? el.label);
      if (!need("x", x) || !need("y", y)) return out;
      if (!t && value === null) {
        warn(`${what}: ohne "text", übersprungen.`);
        return out;
      }
      const s: TextShape = { ...base, type, x, y, text: t };
      const size = num(el.size ?? el.fontSize ?? el.textSize);
      if (size !== null) s.size = clamp(size, 8, 96);
      const align = cleanEnum<"left" | "center" | "right">(el.align ?? el.anchor, ["left", "center", "right"], { start: "left", middle: "center", links: "left", mitte: "center", rechts: "right", end: "right" });
      if (align) s.align = align;
      if (el.bold === true || el.weight === "bold") s.bold = true;
      const w = num(el.w ?? el.width ?? el.maxWidth);
      if (w !== null && w > 20) s.w = w;
      if (value !== null) s.value = value;
      const decimals = num(el.decimals);
      if (decimals !== null) s.decimals = clamp(Math.round(decimals), 0, 6);
      out.push(s);
      return out;
    }
    case "math": {
      const latex = str(el.latex ?? el.text ?? el.formula).slice(0, 400);
      if (!need("x", x) || !need("y", y)) return out;
      if (!latex) {
        warn(`${what}: ohne "latex", übersprungen.`);
        return out;
      }
      const s: MathShape = { ...base, type, x, y, latex };
      const size = num(el.size ?? el.fontSize);
      if (size !== null) s.size = clamp(size, 10, 96);
      out.push(s);
      return out;
    }
    case "icon": {
      const name = str(el.name ?? el.icon).toLowerCase();
      if (!need("x", x) || !need("y", y)) return out;
      if (!Object.hasOwn(ICON_SHAPES, name)) {
        warn(`${what}: Symbol "${name}" gibt es nicht, übersprungen.`);
        return out;
      }
      const s: IconShape = { ...base, type, x, y, name };
      const size = num(el.size);
      if (size !== null) s.size = clamp(size, 10, 300);
      out.push(s);
      return out;
    }
    case "code": {
      const t = typeof el.text === "string" ? el.text.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "").slice(0, 1200) : "";
      if (!need("x", x) || !need("y", y)) return out;
      if (!t) {
        warn(`${what}: ohne "text", übersprungen.`);
        return out;
      }
      const s: CodeShape = { ...base, type, x, y, text: t };
      const lang = str(el.lang);
      if (lang) s.lang = lang.slice(0, 20);
      const size = num(el.size);
      if (size !== null) s.size = clamp(size, 9, 32);
      const hl = intList(el.highlightLines, 60);
      if (hl.length) s.highlightLines = hl;
      out.push(s);
      return out;
    }
    case "table": {
      const columns = (Array.isArray(unpack(el.columns)) ? (unpack(el.columns) as unknown[]) : []).map((c) => str(c).slice(0, 40)).slice(0, 6);
      const rawRows = unpack(el.rows);
      const rows = (Array.isArray(rawRows) ? rawRows : [])
        .map(unpack)
        .map((r) => (Array.isArray(r) ? r.map((c) => str(c).slice(0, 60)) : isDict(r) ? columns.map((c) => str(r[c])) : [str(r)]))
        .slice(0, 10)
        .map((r) => columns.map((_, i) => r[i] ?? ""));
      if (!need("x", x) || !need("y", y)) return out;
      if (columns.length < 1 || !rows.length) {
        warn(`${what}: braucht "columns" und "rows", übersprungen.`);
        return out;
      }
      const s: TableShape = { ...base, type, x, y, columns, rows };
      const size = num(el.size);
      if (size !== null) s.size = clamp(size, 10, 32);
      const hr = intList(el.highlightRows, rows.length);
      const hc = intList(el.highlightColumns, columns.length);
      const cellsRaw = unpack(el.highlightCells);
      const hcell = (Array.isArray(cellsRaw) ? cellsRaw : []).map(xy).filter((p): p is Xy => p !== null && Number.isInteger(p[0]) && Number.isInteger(p[1]) && p[0] >= 1 && p[1] >= 1 && p[0] <= rows.length && p[1] <= columns.length);
      if (hr.length) s.highlightRows = hr;
      if (hc.length) s.highlightColumns = hc;
      if (hcell.length) s.highlightCells = hcell;
      out.push(s);
      return out;
    }
    case "axes": {
      const w = num(el.w ?? el.width);
      const h = num(el.h ?? el.height);
      if (!need("x", x) || !need("y", y) || !need("w", w) || !need("h", h)) return out;
      const xr = range(el.xRange ?? el.xrange ?? el.xDomain) ?? [-5, 5];
      const yr = range(el.yRange ?? el.yrange ?? el.yDomain) ?? [-5, 5];
      if (!range(el.xRange ?? el.xrange ?? el.xDomain)) warn(`${what}: "xRange" fehlt oder ist kein Bereich [von, bis], nehme [-5, 5].`);
      if (!range(el.yRange ?? el.yrange ?? el.yDomain)) warn(`${what}: "yRange" fehlt oder ist kein Bereich [von, bis], nehme [-5, 5].`);
      const s: AxesShape = { ...base, type, x, y, w: Math.max(40, w), h: Math.max(40, h), xRange: xr, yRange: yr };
      if (el.grid === true) s.grid = true;
      const xl = text(el.xLabel);
      const yl = text(el.yLabel);
      if (xl) s.xLabel = xl.slice(0, 30);
      if (yl) s.yLabel = yl.slice(0, 30);
      if (el.hidden === true) s.hidden = true;
      if (s.in) {
        warn(`${what}: Koordinatensysteme stehen nicht in anderen, "in" ignoriert.`);
        delete s.in;
      }
      out.push(s);
      return out;
    }
    case "curve": {
      const fn = str(el.fn ?? el.function ?? el.expr);
      if (!base.in) {
        warn(`${what}: braucht "in" (ID eines Koordinatensystems), übersprungen.`);
        return out;
      }
      const params: Record<string, number> = {};
      const rawParams = unpack(el.params);
      if (isDict(rawParams)) {
        for (const [k, v] of Object.entries(rawParams)) {
          const n = num(v);
          if ((PARAM_NAMES as readonly string[]).includes(k) && n !== null) params[k] = n;
          else warn(`${what}: Parameter "${k}" geht nicht, erlaubt sind ${PARAM_NAMES.join(", ")} mit Zahlenwert.`);
        }
      }
      const problem = fn ? expressionError(fn, Object.keys(params)) : "Term fehlt";
      if (problem) {
        warn(`${what}: Term "${fn}" nicht lesbar (${problem}), übersprungen.`);
        return out;
      }
      const s: CurveShape = withText<CurveShape>({ ...base, type, in: base.in, fn });
      if (Object.keys(params).length) s.params = params;
      const domain = range(el.domain ?? el.x ?? el.range);
      if (domain) s.domain = domain;
      out.push(s);
      return out;
    }
    case "point": {
      const on = str(el.on);
      if (!need("x", x)) return out;
      if (!on && !need("y", y)) return out;
      const s: PointShape = withText<PointShape>({ ...base, type, x, y: y ?? 0 });
      if (on) s.on = on;
      const r = num(el.r ?? el.radius ?? el.size);
      if (r !== null) s.r = clamp(r, 1, 40);
      const pos = cleanEnum<LabelPos>(el.labelPos ?? el.labelPosition, LABEL_POS, { oben: "top", unten: "bottom", links: "left", rechts: "right" });
      if (pos) s.labelPos = pos;
      out.push(s);
      return out;
    }
    case "spring": {
      const from = end(el.from);
      const to = end(el.to);
      if (!from || !to) {
        warn(`${what}: braucht "from" und "to", übersprungen.`);
        return out;
      }
      const s: SpringShape = { ...base, type, from, to };
      const coils = num(el.coils ?? el.windungen);
      if (coils !== null) s.coils = clamp(Math.round(coils), 2, 40);
      const w = num(el.width ?? el.w);
      if (w !== null) s.width = clamp(w, 4, 80);
      out.push(s);
      return out;
    }
    case "group": {
      if (depth >= 3) {
        warn(`${what}: Gruppen höchstens 3 Ebenen tief, übersprungen.`);
        return out;
      }
      const list = unpack(el.children ?? el.shapes ?? el.items);
      const kids = Array.isArray(list) ? list : [];
      if (kids.length > MAX_CHILDREN) warn(`${what}: mehr als ${MAX_CHILDREN} Formen in der Gruppe, der Rest entfällt.`);
      const g: GroupShape = { ...base, type, x: x ?? 0, y: y ?? 0, children: [] };
      if (g.parent === undefined && parent === undefined) delete g.parent;
      if (g.in) {
        warn(`${what}: Gruppen können nicht "in" einem Koordinatensystem stehen, ignoriert.`);
        delete g.in;
      }
      out.push(g);
      for (const k of kids.slice(0, MAX_CHILDREN)) {
        if (typeof k === "string") {
          // Flache Form (gespeicherte Szene): die Kinder stehen einzeln daneben.
          if (k.trim()) g.children.push(k.trim());
          continue;
        }
        const before = out.length;
        cleanShape(k, `${what}`, warn, out, depth + 1, id);
        // Nur direkte Kinder; tiefere hängen an ihrer eigenen Gruppe.
        const direct = out.slice(before).find((s) => s.parent === id);
        if (direct) g.children.push(direct.id);
      }
      return out;
    }
  }
}

function intList(value: unknown, max: number): number[] {
  const v = unpack(value);
  const list = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  return [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= max))];
}

function range(value: unknown): [number, number] | null {
  const v = unpack(value);
  const pair = Array.isArray(v) ? v : isDict(v) ? [v.min ?? v.from ?? v.von, v.max ?? v.to ?? v.bis] : [];
  const a = num(pair[0]);
  const b = num(pair[1]);
  if (a === null || b === null || a === b) return null;
  return a < b ? [a, b] : [b, a];
}

const VERB_ALIASES: Record<string, AnimVerb> = {
  translate: "move", moveto: "move", bewegen: "move", verschieben: "move", go: "move", slide: "move",
  turn: "rotate", spin: "rotate", drehen: "rotate", grow: "scale", zoom: "scale", skalieren: "scale",
  opacity: "fade", fadein: "fade", fadeout: "fade", ausblenden: "fade", einblenden: "fade",
  recolor: "color", farbe: "color", colour: "color", set: "change", morph: "change", update: "change", ändern: "change", aendern: "change",
  follow: "along", path: "along", entlang: "along", orbit: "along", tauschen: "swap", exchange: "swap",
  counter: "count", zählen: "count", zaehlen: "count", write: "draw", zeichnen: "draw", undraw: "erase", wegwischen: "erase",
  blink: "pulse", flash: "pulse", highlight: "pulse", wackeln: "shake", wobble: "shake", halt: "stop", anhalten: "stop",
};
const EASE_ALIASES: Record<string, Ease> = {
  "ease-in-out": "smooth", easeinout: "smooth", "power2.inout": "smooth", default: "smooth", weich: "smooth",
  none: "linear", gleichmaessig: "linear", gleichmäßig: "linear", "ease-in": "in", "ease-out": "out", easein: "in", easeout: "out",
  "sine.inout": "sine", pendel: "sine", sinus: "sine", federnd: "elastic", spring: "elastic",
};

/** Prüft eine Animation. Ziele werden später gegen das Bild geprüft. */
export function cleanAnim(raw: unknown, where: string, warn: Warn): Anim | null {
  const a = unpack(raw);
  if (!isDict(a)) {
    warn(`${where}: Animation ist kein Objekt, übersprungen.`);
    return null;
  }
  const targetRaw = unpack(a.target ?? a.targets ?? a.id ?? a.ids);
  const target = (Array.isArray(targetRaw) ? targetRaw : [targetRaw]).map(str).filter(Boolean).slice(0, 20);
  const verbRaw = str(a.do ?? a.action ?? a.type).toLowerCase().replace(/\s+/g, "");
  const verb = cleanEnum<AnimVerb>(verbRaw, ANIM_VERBS, VERB_ALIASES);
  if (!verb) {
    warn(`${where}: Animation "${verbRaw || "(do fehlt)"}" gibt es nicht, übersprungen. Erlaubt: ${ANIM_VERBS.join(", ")}.`);
    return null;
  }
  if (!target.length) {
    warn(`${where}: ${verb} ohne "target", übersprungen.`);
    return null;
  }
  const anim: Anim = { target, do: verb };
  if (a.to !== undefined) anim.to = unpack(a.to);
  if (a.by !== undefined) anim.by = unpack(a.by);
  if (verbRaw === "fadeout" && anim.to === undefined) anim.to = 0;
  if (verbRaw === "fadein" && anim.to === undefined) anim.to = 1;
  if (a.path !== undefined) {
    const p = unpack(a.path);
    const pts = points(p);
    anim.path = pts.length >= 2 ? pts : str(p);
  }
  if (a.turn === true || a.rotate === true || a.orient === true) anim.turn = true;
  const other = str(a.with ?? a.other ?? a.partner);
  if (other) anim.with = other;
  // swap mit zwei Zielen: das zweite ist der Partner.
  if (verb === "swap" && !anim.with && target.length === 2) {
    anim.with = target[1]!;
    anim.target = [target[0]!];
  }
  const at = num(a.at ?? a.delay ?? a.start);
  if (at !== null) anim.at = clamp(at, 0, 30);
  const sentence = num(a.sentence ?? a.satz);
  if (sentence !== null && sentence >= 1) anim.sentence = Math.min(20, Math.round(sentence));
  const duration = num(a.duration ?? a.dauer ?? a.time);
  if (duration !== null) anim.duration = clamp(duration > 50 ? duration / 1000 : duration, 0.05, 20);
  const ease = cleanEnum<Ease>(a.ease ?? a.easing, EASES, EASE_ALIASES);
  if (ease) anim.ease = ease;
  if (a.loop === true || a.repeat === true || a.repeat === -1 || a.loop === "true" || a.infinite === true) anim.loop = true;
  const times = num(a.times ?? (typeof a.repeat === "number" && a.repeat > 0 ? a.repeat + 1 : undefined));
  if (times !== null && !anim.loop) anim.times = clamp(Math.round(times), 1, 30);
  if (a.yoyo === true || a.alternate === true) anim.yoyo = true;
  const stagger = num(a.stagger);
  if (stagger !== null) anim.stagger = clamp(stagger, 0, 5);
  return anim;
}

// ---------------------------------------------------------------- Geometrie

/** Wo die Form ihren Ankerpunkt hat (x,y) und ihr Rechteck, in Koordinaten ihres Elternteils. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const TEXT_SIZE = 22;
export const INNER_TEXT_SIZE = 20;
export const LINE_TEXT_SIZE = 17;
const CHAR = 0.56;

/** Geschätzte Breite eines Texts (für Prüfungen in Node; im Browser misst der Renderer genau). */
export function estimateText(text: string, size: number, bold = false): { w: number; h: number; lines: number } {
  const lines = text.split("\n");
  const longest = Math.max(...lines.map((l) => l.length), 1);
  return { w: longest * size * (bold ? CHAR + 0.04 : CHAR), h: lines.length * size * 1.25, lines: lines.length };
}

/** Rechnet Einheiten eines Koordinatensystems in Punkte der Fläche um. */
export function axesMap(a: AxesShape): { px: (v: number) => number; py: (v: number) => number; ux: (p: number) => number; uy: (p: number) => number } {
  const [x0, x1] = a.xRange;
  const [y0, y1] = a.yRange;
  return {
    px: (v) => a.x + ((v - x0) / (x1 - x0)) * a.w,
    py: (v) => a.y + a.h - ((v - y0) / (y1 - y0)) * a.h,
    ux: (p) => x0 + ((p - a.x) / a.w) * (x1 - x0),
    uy: (p) => y0 + ((a.y + a.h - p) / a.h) * (y1 - y0),
  };
}

export type Lookup = (id: string) => Shape | undefined;

/** Ein Punkt in Koordinaten der Fläche, falls die Form "in" einem Koordinatensystem steht. */
export function toCanvas(s: Shape, p: Xy, get: Lookup): Xy {
  if (!s.in) return p;
  const a = get(s.in);
  if (!a || a.type !== "axes") return p;
  const m = axesMap(a);
  return [m.px(p[0]), m.py(p[1])];
}

/** y eines Punkts auf einer Kurve. */
export function curveY(c: CurveShape, x: number, params?: Record<string, number>): number {
  const f = compiled(c.fn, Object.keys(c.params ?? {}));
  return f ? f(x, params ?? c.params ?? {}) : NaN;
}

const COMPILED = new Map<string, Fn | null>();

/** Übersetzt einen Term einmal und merkt ihn sich (Kurven werden in jedem Bild neu ausgewertet). */
export function compiled(fn: string, params: readonly string[]): Fn | null {
  const key = `${params.join(",")}|${fn}`;
  if (COMPILED.has(key)) return COMPILED.get(key)!;
  let f: Fn | null = null;
  try {
    f = compileExpression(fn, params);
  } catch {
    f = null;
  }
  if (COMPILED.size > 500) COMPILED.clear();
  COMPILED.set(key, f);
  return f;
}

/** Der Mittelpunkt einer Form (in Koordinaten ihres Elternteils). */
export function center(s: Shape, get: Lookup): Xy {
  const b = bounds(s, get);
  return [b.x + b.w / 2, b.y + b.h / 2];
}

function endPoint(e: End, get: Lookup, owner: Shape): Xy {
  if (typeof e !== "string") return toCanvas(owner, e, get);
  const t = get(e);
  return t ? worldCenter(t, get) : [0, 0];
}

/** Mittelpunkt in Koordinaten der Fläche (Gruppen eingerechnet: verschoben, gedreht, skaliert). */
export function worldCenter(s: Shape, get: Lookup): Xy {
  return toWorld(s, center(s, get), get);
}

/** Bringt einen Punkt aus dem Koordinatensystem des Elternteils von `s` auf die Fläche. */
export function toWorld(s: Shape, p: Xy, get: Lookup): Xy {
  let q = p;
  let parent = s.parent ? get(s.parent) : undefined;
  for (let guard = 0; parent && parent.type === "group" && guard < 5; guard++) {
    q = groupTransform(parent, q);
    parent = parent.parent ? get(parent.parent) : undefined;
  }
  return q;
}

/** Wendet die Lage einer Gruppe auf einen Punkt in ihrem Inneren an. */
export function groupTransform(g: GroupShape, p: Xy): Xy {
  const s = g.scale ?? 1;
  const a = ((g.rotate ?? 0) * Math.PI) / 180;
  const [px, py] = g.pivot ?? [0, 0];
  // Kinder liegen relativ zu (x, y); gedreht wird um den Drehpunkt (relativ zur Gruppe), Vorgabe der Ursprung.
  const dx = (p[0] - px) * s;
  const dy = (p[1] - py) * s;
  return [g.x + px + dx * Math.cos(a) - dy * Math.sin(a), g.y + py + dx * Math.sin(a) + dy * Math.cos(a)];
}

/** Ungefähres Rechteck einer Form, in Koordinaten ihres Elternteils (ohne eigene Drehung). */
export function bounds(s: Shape, get: Lookup): Box {
  const fromPts = (pts: Xy[], pad = 0): Box => {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x = Math.min(...xs) - pad;
    const y = Math.min(...ys) - pad;
    return { x, y, w: Math.max(...xs) - x + pad, h: Math.max(...ys) - y + pad };
  };
  const at = (p: Xy) => toCanvas(s, p, get);
  switch (s.type) {
    case "rect": {
      const [x, y] = at([s.x, s.y]);
      return { x, y, w: s.w, h: s.h };
    }
    case "circle": {
      const [x, y] = at([s.x, s.y]);
      return { x: x - s.r, y: y - s.r, w: 2 * s.r, h: 2 * s.r };
    }
    case "ellipse": {
      const [x, y] = at([s.x, s.y]);
      return { x: x - s.rx, y: y - s.ry, w: 2 * s.rx, h: 2 * s.ry };
    }
    case "arc": {
      const [x, y] = at([s.x, s.y]);
      return { x: x - s.r, y: y - s.r, w: 2 * s.r, h: 2 * s.r };
    }
    case "point": {
      const [x, y] = pointXy(s, get);
      const r = s.r ?? 6;
      return { x: x - r, y: y - r, w: 2 * r, h: 2 * r };
    }
    case "line":
    case "spring":
      return fromPts([endPoint(s.from, get, s), endPoint(s.to, get, s)], 2);
    case "path":
    case "polygon":
      return fromPts(s.points.map(at), 2);
    case "text": {
      const [x, y] = at([s.x, s.y]);
      const size = s.size ?? TEXT_SIZE;
      const t = estimateText(displayText(s), size, s.bold);
      const w = s.w ? Math.min(t.w, s.w) : t.w;
      const lines = s.w && t.w > s.w ? Math.ceil(t.w / s.w) * t.lines : t.lines;
      const h = lines * size * 1.25;
      const left = s.align === "left" ? x : s.align === "right" ? x - w : x - w / 2;
      return { x: left, y: y - h / 2, w, h };
    }
    case "math": {
      const [x, y] = at([s.x, s.y]);
      const size = s.size ?? 26;
      const w = Math.max(size, s.latex.replace(/\\[a-z]+|[{}^_]/gi, "x").length * size * 0.42);
      const h = size * (/\\frac|\\sum|\\int|\\sqrt/.test(s.latex) ? 2.2 : 1.4);
      return { x: x - w / 2, y: y - h / 2, w, h };
    }
    case "icon": {
      const [x, y] = at([s.x, s.y]);
      const size = s.size ?? 48;
      return { x: x - size / 2, y: y - size / 2, w: size, h: size };
    }
    case "code": {
      const [x, y] = at([s.x, s.y]);
      const size = s.size ?? 16;
      const lines = s.text.split("\n");
      return { x, y, w: Math.max(...lines.map((l) => l.length)) * size * 0.61 + 32, h: lines.length * size * 1.5 + 24 };
    }
    case "table": {
      const [x, y] = at([s.x, s.y]);
      const size = s.size ?? 17;
      const widths = s.columns.map((c, i) => Math.max(c.length, ...s.rows.map((r) => (r[i] ?? "").length)) * size * CHAR + 26);
      return { x, y, w: widths.reduce((a, b) => a + b, 0), h: (s.rows.length + 1) * size * 2 };
    }
    case "axes":
      return { x: s.x, y: s.y, w: s.w, h: s.h };
    case "curve": {
      const a = get(s.in);
      return a && a.type === "axes" ? { x: a.x, y: a.y, w: a.w, h: a.h } : { x: 0, y: 0, w: 0, h: 0 };
    }
    case "group": {
      const kids = s.children.map(get).filter((k): k is Shape => !!k);
      if (!kids.length) return { x: s.x, y: s.y, w: 0, h: 0 };
      const corners = kids.flatMap((k) => {
        const b = bounds(k, get);
        return ([[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]] as Xy[]).map((p) => groupTransform(s, p));
      });
      return fromPts(corners);
    }
  }
}

/** Mitte eines Punkts, auch wenn er auf einer Kurve sitzt (on). */
export function pointXy(p: PointShape, get: Lookup): Xy {
  if (p.on) {
    const c = get(p.on);
    if (c && c.type === "curve") {
      const a = get(c.in);
      if (a && a.type === "axes") {
        const m = axesMap(a);
        return [m.px(p.x), m.py(curveY(c, p.x))];
      }
    }
  }
  return toCanvas(p, [p.x, p.y], get);
}

export function displayText(t: TextShape): string {
  if (t.value === undefined) return t.text;
  const v = formatValue(t.value, t.decimals);
  return t.text.includes("{}") ? t.text.replace("{}", v) : t.text ? `${t.text} ${v}` : v;
}

export function formatValue(v: number, decimals?: number): string {
  const d = decimals ?? (Number.isInteger(v) ? 0 : Math.min(2, (String(v).split(".")[1] ?? "").length));
  return v.toFixed(d).replace(".", ",").replace(/^-0(,0+)?$/, "0$1");
}

/** Punkte entlang einer Form, für "along": in Koordinaten der Fläche. */
export function pathOf(s: Shape, get: Lookup): Xy[] {
  const world = (p: Xy) => toWorld(s, p, get);
  const circle = (cx: number, cy: number, rx: number, ry: number, a0 = 0, a1 = 360): Xy[] => {
    const n = Math.max(12, Math.round(Math.abs(a1 - a0) / 6));
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
      return world([cx + rx * Math.cos(a), cy - ry * Math.sin(a)]);
    });
  };
  switch (s.type) {
    case "line": {
      const a = endPoint(s.from, get, s);
      const b = endPoint(s.to, get, s);
      if (!s.bend) return [a, b];
      const c = bendControl(a, b, s.bend);
      return Array.from({ length: 25 }, (_, i) => {
        const t = i / 24;
        return [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]] as Xy;
      });
    }
    case "spring":
      return [endPoint(s.from, get, s), endPoint(s.to, get, s)];
    case "path":
      return (s.closed ? [...s.points, s.points[0]!] : s.points).map((p) => world(toCanvas(s, p, get)));
    case "polygon":
      return [...s.points, s.points[0]!].map((p) => world(toCanvas(s, p, get)));
    case "circle": {
      const [x, y] = toCanvas(s, [s.x, s.y], get);
      return circle(x, y, s.r, s.r);
    }
    case "ellipse": {
      const [x, y] = toCanvas(s, [s.x, s.y], get);
      return circle(x, y, s.rx, s.ry);
    }
    case "arc": {
      const [x, y] = toCanvas(s, [s.x, s.y], get);
      return circle(x, y, s.r, s.r, s.start, s.end);
    }
    case "rect": {
      const [x, y] = toCanvas(s, [s.x, s.y], get);
      return ([[x, y], [x + s.w, y], [x + s.w, y + s.h], [x, y + s.h], [x, y]] as Xy[]).map(world);
    }
    case "curve": {
      const a = get(s.in);
      if (!a || a.type !== "axes") return [];
      const m = axesMap(a);
      const [d0, d1] = s.domain ?? a.xRange;
      const out: Xy[] = [];
      for (let i = 0; i <= 80; i++) {
        const x = d0 + ((d1 - d0) * i) / 80;
        const y = curveY(s, x);
        if (Number.isFinite(y)) out.push([m.px(x), m.py(y)]);
      }
      return out;
    }
    default: {
      const b = bounds(s, get);
      return ([[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h], [b.x, b.y]] as Xy[]).map(world);
    }
  }
}

/** Kontrollpunkt einer gebogenen Linie: senkrecht zur Mitte versetzt. */
export function bendControl(a: Xy, b: Xy, bend: number): Xy {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  // Positiv biegt nach links (in Laufrichtung gesehen), wie ein Bogen nach oben bei einer Linie nach rechts.
  return [mx + (dy / len) * bend * len * 0.5, my - (dx / len) * bend * len * 0.5];
}

// ---------------------------------------------------------------- Zustand

/** Das Bild zu einem Zeitpunkt: alle Formen, flach, mit Zeichenreihenfolge. */
export class CanvasState {
  readonly shapes = new Map<string, Shape>();
  /** Formen ohne Gruppe, in Zeichenreihenfolge. */
  order: string[] = [];

  clone(): CanvasState {
    const c = new CanvasState();
    for (const [k, v] of this.shapes) c.shapes.set(k, structuredClone(v));
    c.order = [...this.order];
    return c;
  }

  readonly get: Lookup = (id) => this.shapes.get(id);

  /** Alle Formen in Zeichenreihenfolge (Gruppen vor ihren Kindern). */
  list(): Shape[] {
    const out: Shape[] = [];
    const visit = (id: string, depth: number) => {
      const s = this.shapes.get(id);
      if (!s || depth > 4) return;
      out.push(s);
      if (s.type === "group") for (const c of s.children) visit(c, depth + 1);
    };
    for (const id of this.order) visit(id, 0);
    return out;
  }

  /** Entfernt eine Form samt Kindern. */
  remove(id: string): void {
    const s = this.shapes.get(id);
    if (!s) return;
    if (s.type === "group") for (const c of s.children) this.remove(c);
    this.shapes.delete(id);
    if (s.parent) {
      const g = this.shapes.get(s.parent);
      if (g?.type === "group") g.children = g.children.filter((c) => c !== id);
    }
    this.order = this.order.filter((o) => o !== id);
  }

  /** Was von einer anderen Form abhängt (Linienenden, Koordinatensystem, Kurve), verschwindet mit ihr. */
  prune(): string[] {
    const gone: string[] = [];
    for (let changed = true; changed; ) {
      changed = false;
      for (const s of [...this.shapes.values()]) {
        const refs = dependencies(s);
        if (refs.some((r) => !this.shapes.has(r))) {
          this.remove(s.id);
          gone.push(s.id);
          changed = true;
        }
      }
    }
    return gone;
  }
}

/** IDs, ohne die eine Form nicht gezeichnet werden kann. */
export function dependencies(s: Shape): string[] {
  const out: string[] = [];
  if (s.in) out.push(s.in);
  if ((s.type === "line" || s.type === "spring") && typeof s.from === "string") out.push(s.from);
  if ((s.type === "line" || s.type === "spring") && typeof s.to === "string") out.push(s.to);
  if (s.type === "point" && s.on) out.push(s.on);
  return out;
}

/** Felder, die eine Form zur Position macht (für move "to" und swap). */
function moveTo(s: Shape, target: Xy, get: Lookup): Partial<Shape> {
  switch (s.type) {
    case "rect":
    case "code":
    case "table":
    case "circle":
    case "ellipse":
    case "arc":
    case "text":
    case "math":
    case "icon":
    case "point":
    case "group":
    case "axes":
      return { x: target[0], y: target[1] } as Partial<Shape>;
    case "path":
    case "polygon": {
      const c = center(s, get);
      const inUnits: Xy = s.in ? unitsDelta(s, c, target, get) : [target[0] - c[0], target[1] - c[1]];
      return { points: s.points.map((p) => [p[0] + inUnits[0], p[1] + inUnits[1]] as Xy) } as Partial<Shape>;
    }
    case "line":
    case "spring": {
      const pts = [s.from, s.to].filter((e): e is Xy => typeof e !== "string");
      if (!pts.length) return {};
      const c: Xy = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
      const d = s.in ? [target[0] - c[0], target[1] - c[1]] : [target[0] - c[0], target[1] - c[1]];
      const shift = (e: End): End => (typeof e === "string" ? e : [e[0] + d[0]!, e[1] + d[1]!]);
      return { from: shift(s.from), to: shift(s.to) } as Partial<Shape>;
    }
    case "curve":
      return {};
  }
}

function unitsDelta(s: Shape, centerCanvas: Xy, target: Xy, get: Lookup): Xy {
  // Bei "in": center() liefert Punkte der Fläche, das Ziel ist in Einheiten.
  const a = s.in ? get(s.in) : undefined;
  if (!a || a.type !== "axes") return [target[0] - centerCanvas[0], target[1] - centerCanvas[1]];
  const m = axesMap(a);
  return [target[0] - m.ux(centerCanvas[0]), target[1] - m.uy(centerCanvas[1])];
}

/** Verschiebt eine Form um (dx, dy) in ihren eigenen Koordinaten. */
function moveBy(s: Shape, d: Xy): Partial<Shape> {
  const shift = (p: Xy): Xy => [p[0] + d[0], p[1] + d[1]];
  switch (s.type) {
    case "path":
    case "polygon":
      return { points: s.points.map(shift) } as Partial<Shape>;
    case "line":
    case "spring":
      return { from: typeof s.from === "string" ? s.from : shift(s.from), to: typeof s.to === "string" ? s.to : shift(s.to) } as Partial<Shape>;
    case "curve":
      return {};
    default:
      return { x: (s as { x: number }).x + d[0], y: (s as { y: number }).y + d[1] } as Partial<Shape>;
  }
}

/** Setzt eine Form so, dass ihr Mittelpunkt (in Koordinaten des Elternteils) bei `c` liegt. */
export function centerAt(s: Shape, c: Xy, get: Lookup): Partial<Shape> {
  const now = center(s, get);
  let d: Xy = [c[0] - now[0], c[1] - now[1]];
  if (s.in) {
    const a = get(s.in);
    if (a && a.type === "axes") {
      const m = axesMap(a);
      d = [m.ux(c[0]) - m.ux(now[0]), m.uy(c[1]) - m.uy(now[1])];
    }
  }
  return moveBy(s, d);
}

/** Bringt einen Punkt der Fläche in das Koordinatensystem der Gruppe, in der `s` steckt. */
export function fromWorld(s: Shape, p: Xy, get: Lookup): Xy {
  const chain: GroupShape[] = [];
  let parent = s.parent ? get(s.parent) : undefined;
  for (let guard = 0; parent && parent.type === "group" && guard < 5; guard++) {
    chain.unshift(parent);
    parent = parent.parent ? get(parent.parent) : undefined;
  }
  let q = p;
  for (const g of chain) {
    const sc = g.scale ?? 1;
    const a = (-(g.rotate ?? 0) * Math.PI) / 180;
    const [px, py] = g.pivot ?? [0, 0];
    const dx = q[0] - g.x - px;
    const dy = q[1] - g.y - py;
    q = [px + (dx * Math.cos(a) - dy * Math.sin(a)) / sc, py + (dx * Math.sin(a) + dy * Math.cos(a)) / sc];
  }
  return q;
}

const DEFAULT_DURATION: Record<AnimVerb, number> = {
  move: 0.8, rotate: 0.8, scale: 0.6, fade: 0.4, color: 0.5, change: 0.8, along: 1.6, swap: 0.9, count: 1.2, draw: 1.0, erase: 0.6, pulse: 0.6, shake: 0.5, stop: 0.4,
};

/** Felder, die "change" ändern darf, je nach Art der Form. */
const CHANGEABLE = new Set([
  "x", "y", "w", "h", "r", "rx", "ry", "start", "end", "from", "to", "points", "bend", "color", "fill", "stroke", "opacity", "rotate", "scale",
  "text", "size", "textSize", "value", "params", "latex", "xRange", "yRange", "domain", "coils", "width", "highlightLines", "highlightRows",
  "highlightColumns", "highlightCells", "rows", "columns", "dash", "labelPos", "name", "pivot", "arrow",
]);

/** Felder, die jede Form auch dann ändern kann, wenn sie beim Zeichnen fehlten. */
const COMMON_OPTIONAL = ["color", "fill", "stroke", "opacity", "rotate", "scale", "dash", "pivot"];
/** Dazu je Art die optionalen Felder, die "change" nachträglich setzen darf. */
const OPTIONAL_FIELDS: Partial<Record<ShapeType, string[]>> = {
  rect: ["r", "text", "textSize"],
  circle: ["text", "textSize"],
  ellipse: ["text", "textSize"],
  line: ["bend", "arrow", "text", "textSize"],
  path: ["arrow"],
  polygon: ["text", "textSize"],
  arc: ["text", "textSize"],
  text: ["size", "value", "w"],
  math: ["size"],
  icon: ["size"],
  code: ["size", "highlightLines"],
  table: ["size", "highlightRows", "highlightColumns", "highlightCells"],
  axes: [],
  curve: ["params", "domain", "text", "textSize"],
  point: ["r", "text", "textSize", "labelPos"],
  spring: ["coils", "width"],
};

export interface StepInput {
  id: string;
  say?: string;
  draw?: unknown[];
  animate?: unknown[];
  hide?: string[];
  highlight?: string[];
}

export interface CleanCanvasStep {
  draw: Shape[];
  animate: Anim[];
}

/** Bereinigt draw und animate eines Schritts. */
export function cleanCanvasStep(s: Dict, where: string, warn: Warn): CleanCanvasStep {
  const drawRaw = unpack(s.draw ?? s.shapes);
  const drawList = Array.isArray(drawRaw) ? drawRaw : isDict(drawRaw) ? [drawRaw] : [];
  const draw: Shape[] = [];
  for (const d of drawList) cleanShape(d, where, warn, draw);
  const topLevel = draw.filter((d) => !d.parent);
  if (topLevel.length > MAX_DRAW) {
    warn(`${where}: mehr als ${MAX_DRAW} Formen in draw, der Rest entfällt.`);
    const keep = new Set(topLevel.slice(0, MAX_DRAW).map((d) => d.id));
    const keepAll = (s: Shape): boolean => (s.parent ? keepAll(draw.find((d) => d.id === s.parent)!) : keep.has(s.id));
    draw.splice(0, draw.length, ...draw.filter(keepAll));
  }
  // Doppelte IDs im selben Schritt: die spätere gilt.
  const seen = new Map<string, number>();
  draw.forEach((d, i) => seen.set(d.id, i));
  const unique = draw.filter((d, i) => seen.get(d.id) === i);
  if (unique.length < draw.length) warn(`${where}: dieselbe id mehrmals in draw, die letzte gilt.`);
  const animRaw = unpack(s.animate ?? s.animations ?? s.anim);
  const animList = Array.isArray(animRaw) ? animRaw : isDict(animRaw) ? [animRaw] : [];
  if (animList.length > MAX_ANIMS) warn(`${where}: mehr als ${MAX_ANIMS} Animationen, der Rest entfällt.`);
  const animate = animList.slice(0, MAX_ANIMS).map((a) => cleanAnim(a, where, warn)).filter((a): a is Anim => a !== null);
  return { draw: unique, animate };
}

interface PlanStep {
  id: string;
  draw?: Shape[];
  animate?: Anim[];
  hide?: string[];
  highlight?: string[];
}

/**
 * Rechnet die Zeichenfläche Schritt für Schritt aus. Für jeden Schritt: was zu Beginn und am Ende zu sehen ist,
 * welche Bewegungen laufen und welche Schleifen weiterlaufen. Warnungen gehen an `warn`.
 */
export function planCanvas(steps: readonly PlanStep[], warn: Warn = () => {}): CanvasFrame[] {
  const frames: CanvasFrame[] = [];
  let state = new CanvasState();
  let loops: Motion[] = [];
  for (const step of steps) {
    const where = `Schritt "${step.id}"`;
    state = state.clone();
    // 1. Verschwinden.
    for (const id of step.hide ?? []) {
      if (state.shapes.has(id)) state.remove(id);
    }
    // 2. Zeichnen (neu oder geändert).
    const entering: string[] = [];
    const before = new Map<string, Shape>();
    for (const shape of step.draw ?? []) {
      const old = state.shapes.get(shape.id);
      const s = structuredClone(shape);
      if (old && old.type === "group" && s.type === "group") {
        // Neue Fassung der Gruppe: alte Kinder, die nicht mehr dabei sind, verschwinden.
        for (const c of old.children) if (!s.children.includes(c)) state.remove(c);
      }
      if (s.parent && state.shapes.get(s.parent)?.type !== "group") {
        warn(`${where}: ${s.type} "${s.id}" gehört zu Gruppe "${s.parent}", die nicht im Bild ist; ohne Gruppe gezeichnet.`);
        delete s.parent;
      }
      if (old && old.parent !== s.parent) {
        // Umgezogen (in eine Gruppe oder heraus): als neue Form behandeln.
        state.remove(old.id);
      }
      const known = state.shapes.get(s.id);
      if (known && known.type !== s.type) {
        state.remove(s.id);
      }
      const still = state.shapes.get(s.id);
      if (still) {
        before.set(s.id, still);
        // Geänderte Form: Schleifen darauf enden.
        loops = loops.filter((l) => l.target !== s.id && l.other !== s.id);
      } else {
        entering.push(s.id);
        if (!s.parent) state.order.push(s.id);
      }
      state.shapes.set(s.id, s);
      if (s.parent) {
        const g = state.shapes.get(s.parent);
        if (g?.type === "group" && !g.children.includes(s.id)) g.children.push(s.id);
      }
    }
    // Verweise prüfen: Linien an Formen, Formen in Koordinatensystemen.
    for (const id of state.prune()) {
      const s = (step.draw ?? []).find((d) => d.id === id);
      if (s) warn(`${where}: ${s.type} "${id}" verweist auf etwas, das nicht im Bild ist (${dependencies(s).filter((r) => !state.shapes.has(r)).join(", ")}), übersprungen.`);
      const i = entering.indexOf(id);
      if (i >= 0) entering.splice(i, 1);
      before.delete(id);
    }
    for (const s of state.shapes.values()) {
      if (s.type === "point" && s.on && state.shapes.get(s.on)?.type !== "curve") {
        warn(`${where}: point "${s.id}": "on" muss eine Kurve (curve) sein, ignoriert.`);
        delete s.on;
      }
      if (s.in && state.shapes.get(s.in)?.type !== "axes") {
        warn(`${where}: ${s.type} "${s.id}": "in" muss ein Koordinatensystem (axes) sein, ignoriert.`);
        delete s.in;
      }
    }
    if (state.shapes.size > MAX_SHAPES) warn(`${where}: mehr als ${MAX_SHAPES} Formen gleichzeitig im Bild. Blende Erledigtes aus.`);
    // Schleifen von Formen, die weg sind, enden.
    loops = loops.filter((l) => state.shapes.has(l.target) && (!l.other || state.shapes.has(l.other)));
    const start = state.clone();
    // Was zu Beginn des Schritts läuft; stop oder neue Bewegungen beenden es unterwegs.
    const frameLoops = loops.slice();

    // 3. Animationen in zeitlicher Reihenfolge auf den Endzustand anwenden.
    const motions: Motion[] = [];
    const ordered = (step.animate ?? []).map((a, i) => ({ a, i })).sort((p, q) => (p.a.sentence ?? 1) - (q.a.sentence ?? 1) || (p.a.at ?? 0) - (q.a.at ?? 0) || p.i - q.i);
    for (const { a, i } of ordered) {
      a.target.forEach((target, n) => {
        const m = motionFor(a, target, n, `${step.id}#${i}.${n}`, state, `${where}: ${a.do} "${target}"`, warn);
        if (!m) return;
        motions.push(m);
        if (m.kind === "stop") {
          loops = loops.filter((l) => l.target !== target && l.other !== target);
          return;
        }
        // Eine neue Bewegung auf denselben Feldern beendet eine laufende Schleife.
        const fields = new Set(motionFields(m));
        loops = loops.filter((l) => !(l.target === target && motionFields(l).some((f) => fields.has(f))));
      });
    }
    const loopNow = motions.filter((m) => m.loop);
    if (loops.length + loopNow.length > MAX_LOOPS) warn(`${where}: mehr als ${MAX_LOOPS} Schleifen gleichzeitig, die ältesten enden.`);
    loops = [...loops, ...loopNow].slice(-MAX_LOOPS);

    // Hervorhebungen
    const highlight: string[] = [];
    for (const id of step.highlight ?? []) {
      if (state.shapes.has(id)) highlight.push(id);
      // Ohne Formen und ohne draw ist es ein Schritt im alten Format: dessen Hervorhebungen prüft computeVisual.
      else if (state.shapes.size || step.draw?.length) warn(`${where}: highlight "${id}" ist nicht im Bild, übersprungen.`);
    }
    frames.push({ start: start.list(), end: state.list(), entering, before, motions, loops: frameLoops, highlight: [...new Set(highlight)] });
  }
  return frames;
}

/** Welche Felder eine Bewegung verändert (für Konflikte mit Schleifen). */
function motionFields(m: Motion): string[] {
  if (m.kind === "along" || m.kind === "swap") return ["x", "y", "points", "from", "to", ...(m.turn ? ["rotate"] : [])];
  if (m.kind === "pulse" || m.kind === "shake") return [];
  return Object.keys(m.props);
}

/** Rechnet eine Animation für ein Ziel aus und wendet ihren Endzustand auf `state` an. */
function motionFor(a: Anim, target: string, n: number, key: string, state: CanvasState, where: string, warn: Warn): Motion | null {
  const s = state.shapes.get(target);
  if (!s) {
    warn(`${where}: Ziel ist nicht im Bild, übersprungen.`);
    return null;
  }
  const get = state.get;
  const base = {
    key,
    target,
    at: round((a.at ?? 0) + n * (a.stagger ?? 0)),
    sentence: a.sentence ?? 1,
    duration: a.duration ?? DEFAULT_DURATION[a.do],
    ease: a.ease ?? (a.do === "along" ? "linear" : a.loop && a.yoyo ? "sine" : "smooth"),
    loop: Boolean(a.loop),
    times: a.loop ? 1 : (a.times ?? 1),
    yoyo: Boolean(a.yoyo),
  } satisfies Omit<Motion, "kind" | "props">;
  // Endzustand: nach einer geraden Zahl von Hin- und Rückwegen ist alles wieder am Anfang.
  const settles = !base.loop && !(base.yoyo && base.times % 2 === 0);
  const apply = (props: Record<string, unknown>) => {
    if (settles) Object.assign(s, props);
  };
  const number = (v: unknown, field: string): number | null => {
    const x = num(isDict(v) ? v[field] : v);
    if (x === null) warn(`${where}: "to" bzw. "by" fehlt oder ist keine Zahl, übersprungen.`);
    return x;
  };

  switch (a.do) {
    case "move": {
      const by = xy(a.by);
      const to = xy(a.to);
      if (!by && !to) {
        warn(`${where}: braucht "to": [x, y] oder "by": [dx, dy], übersprungen.`);
        return null;
      }
      if (s.type === "curve") {
        warn(`${where}: Kurven bewegt man über ihr Koordinatensystem oder mit change (params), übersprungen.`);
        return null;
      }
      const props = (to ? moveTo(s, to, get) : moveBy(s, by!)) as Record<string, unknown>;
      if (!Object.keys(props).length) {
        warn(`${where}: lässt sich so nicht verschieben (Enden hängen an Formen), übersprungen.`);
        return null;
      }
      apply(props);
      return { ...base, kind: "tween", props };
    }
    case "rotate": {
      const now = s.rotate ?? 0;
      const by = num(a.by);
      const to = by !== null ? now + by : number(a.to, "rotate");
      if (to === null) return null;
      const props: Record<string, unknown> = { rotate: to };
      apply(props);
      return { ...base, kind: "tween", props };
    }
    case "scale": {
      const to = number(a.to ?? a.by, "scale");
      if (to === null) return null;
      const props = { scale: clamp(to, 0.01, 20) };
      apply(props);
      return { ...base, kind: "tween", props };
    }
    case "fade": {
      const to = num(isDict(a.to) ? a.to.opacity : a.to) ?? 0;
      const props = { opacity: clamp(to, 0, 1) };
      apply(props);
      return { ...base, kind: "tween", props };
    }
    case "color": {
      const raw = isDict(a.to) ? a.to.color : a.to;
      const c = cleanColor(raw, where, warn);
      if (!c) {
        if (raw === undefined) warn(`${where}: braucht "to": Farbe, übersprungen.`);
        return null;
      }
      const props = { color: c };
      apply(props);
      return { ...base, kind: "tween", props };
    }
    case "count": {
      if (s.type !== "text") {
        warn(`${where}: zählen geht nur bei text, übersprungen.`);
        return null;
      }
      const to = number(a.to, "value");
      if (to === null) return null;
      const props = { value: to };
      if (s.value === undefined) s.value = 0;
      apply(props);
      return { ...base, kind: "tween", props };
    }
    case "draw":
    case "erase": {
      const props = { drawn: a.do === "draw" ? 1 : 0 };
      apply(props);
      return { ...base, kind: "tween", props };
    }
    case "change": {
      if (!isDict(a.to)) {
        warn(`${where}: braucht "to": { Feld: Wert, ... }, übersprungen.`);
        return null;
      }
      const props: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(a.to)) {
        if (!CHANGEABLE.has(k) || !(k in s || COMMON_OPTIONAL.includes(k) || (OPTIONAL_FIELDS[s.type] ?? []).includes(k))) {
          warn(`${where}: Feld "${k}" lässt sich bei ${s.type} nicht ändern, ignoriert.`);
          continue;
        }
        const clean = cleanField(s, k, v, where, warn);
        if (clean !== undefined) props[k] = clean;
      }
      if (!Object.keys(props).length) return null;
      apply(props);
      return { ...base, kind: "tween", props };
    }
    case "along": {
      let path: Xy[] = [];
      if (Array.isArray(a.path)) path = a.path.map((p) => toCanvas(s.in ? s : ({ in: undefined } as unknown as Shape), p, get));
      else if (typeof a.path === "string" && a.path) {
        const p = state.shapes.get(a.path);
        if (!p) {
          warn(`${where}: Weg "${a.path}" ist nicht im Bild, übersprungen.`);
          return null;
        }
        path = pathOf(p, get);
      }
      if (path.length < 2) {
        warn(`${where}: braucht "path" (ID einer Linie, eines Kreises, einer Kurve ... oder Punkte), übersprungen.`);
        return null;
      }
      if (s.type === "line" || s.type === "spring" || s.type === "curve") {
        warn(`${where}: Linien, Federn und Kurven können nicht entlang eines Wegs fahren, übersprungen.`);
        return null;
      }
      // Der Weg liegt in Koordinaten der Fläche; das Ziel bewegt sich in denen seiner Gruppe.
      const local = path.map((p) => fromWorld(s, p, get));
      const last = base.loop || (base.yoyo && base.times % 2 === 0) ? local[0]! : local.at(-1)!;
      const props = centerAt(s, last, get) as Record<string, unknown>;
      if (a.turn) {
        const [p, q] = base.loop || (base.yoyo && base.times % 2 === 0) ? [local[0]!, local[1]!] : [local.at(-2)!, local.at(-1)!];
        props.rotate = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
      }
      // Auch eine Schleife steht danach am Anfang des Wegs.
      Object.assign(s, props);
      return { ...base, kind: "along", props, path: local, turn: Boolean(a.turn) };
    }
    case "swap": {
      const other = a.with ? state.shapes.get(a.with) : undefined;
      if (!other) {
        warn(`${where}: braucht "with" (ID des Tauschpartners im Bild), übersprungen.`);
        return null;
      }
      if (other.id === s.id) return null;
      if (other.parent !== s.parent) {
        warn(`${where}: Tauschen geht nur zwischen Formen derselben Gruppe, übersprungen.`);
        return null;
      }
      const cs = center(s, get);
      const co = center(other, get);
      const props = centerAt(s, co, get) as Record<string, unknown>;
      const otherProps = centerAt(other, cs, get) as Record<string, unknown>;
      if (settles) {
        Object.assign(s, props);
        Object.assign(other, otherProps);
      }
      return { ...base, kind: "swap", other: other.id, props, otherProps };
    }
    case "pulse":
    case "shake":
      return { ...base, kind: a.do, props: {} };
    case "stop":
      return { ...base, kind: "stop", props: {} };
  }
}

/** Prüft einen Wert für "change". */
function cleanField(s: Shape, k: string, v: unknown, where: string, warn: Warn): unknown {
  switch (k) {
    case "color":
      return cleanColor(v, where, warn) ?? undefined;
    case "fill":
      return cleanEnum<FillStyle>(v, ["none", "light", "solid"]) ?? undefined;
    case "from":
    case "to":
      return end(v) ?? undefined;
    case "pivot":
      return xy(v) ?? undefined;
    case "points": {
      const p = points(v);
      return p.length >= 2 ? p : undefined;
    }
    case "params": {
      if (!isDict(v) || s.type !== "curve") return undefined;
      const out: Record<string, number> = { ...(s.params ?? {}) };
      for (const [name, value] of Object.entries(v)) {
        const n = num(value);
        if (n !== null && name in out) out[name] = n;
        else warn(`${where}: Parameter "${name}" hat die Kurve nicht (beim Zeichnen in params angeben), ignoriert.`);
      }
      return out;
    }
    case "xRange":
    case "yRange":
    case "domain":
      return range(v) ?? undefined;
    case "text":
    case "latex":
    case "name":
      return str(v).slice(0, 400) || undefined;
    case "labelPos":
      return cleanEnum<LabelPos>(v, LABEL_POS) ?? undefined;
    case "arrow":
      return cleanEnum<ArrowHeads>(v, ["none", "end", "start", "both"]) ?? undefined;
    case "dash":
      return v === true;
    case "rows":
    case "columns":
    case "highlightLines":
    case "highlightRows":
    case "highlightColumns":
    case "highlightCells":
      return Array.isArray(unpack(v)) ? unpack(v) : undefined;
    default: {
      const n = num(v);
      if (n === null) warn(`${where}: "${k}" ist keine Zahl, ignoriert.`);
      return n ?? undefined;
    }
  }
}

// ---------------------------------------------------------------- Prüfen und beschreiben

/** Hinweise, was in einem Bild schiefgehen kann: außerhalb der Fläche, Texte übereinander, zu kleine Schrift. */
export function lintCanvas(shapes: readonly Shape[], where: string, warn: Warn): void {
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const get: Lookup = (id) => byId.get(id);
  const world = (s: Shape): Box => {
    const b = bounds(s, get);
    if (!s.parent) return b;
    const corners = ([[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]] as Xy[]).map((p) => toWorld(s, p, get));
    const xs = corners.map((p) => p[0]);
    const ys = corners.map((p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };
  const texts: { s: Shape; b: Box }[] = [];
  for (const s of shapes) {
    if (s.type === "group" || (s.type === "axes" && s.hidden)) continue;
    const b = world(s);
    const out = Math.max(-b.x, -b.y, b.x + b.w - CANVAS_W, b.y + b.h - CANVAS_H);
    if (out > 8) warn(`${where}: ${s.type} "${s.id}" ragt über den Rand der Zeichenfläche (0-${CANVAS_W} × 0-${CANVAS_H}) hinaus.`);
    const size = s.type === "text" ? (s.size ?? TEXT_SIZE) : "textSize" in s && s.textSize !== undefined ? s.textSize : null;
    if (size !== null && size < 13) warn(`${where}: Schrift in "${s.id}" ist mit ${size} sehr klein, besser mindestens 16.`);
    if (s.type === "text" || s.type === "math" || ("text" in s && s.text && (s.type === "rect" || s.type === "circle" || s.type === "ellipse"))) texts.push({ s, b });
  }
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i]!.b;
      const b = texts[j]!.b;
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (w <= 0 || h <= 0) continue;
      const small = Math.min(a.w * a.h, b.w * b.h) || 1;
      if ((w * h) / small > 0.3) warn(`${where}: "${texts[i]!.s.id}" und "${texts[j]!.s.id}" liegen übereinander, Texte überdecken sich.`);
    }
  }
}

const r0 = (v: number) => Math.round(v);
const fmt = (p: Xy) => `${r0(p[0])},${r0(p[1])}`;

/** Kurzer Text, der eine Form beschreibt (für Claude und für Screenreader). */
export function describeShape(s: Shape): string {
  const where = s.in ? ` in ${s.in}` : s.parent ? ` in Gruppe ${s.parent}` : "";
  const label = "text" in s && s.text && s.type !== "text" ? ` "${s.text}"` : "";
  const color = s.color ? ` ${s.color}` : "";
  const endText = (e: End) => (typeof e === "string" ? e : fmt(e));
  switch (s.type) {
    case "rect":
      return `Rechteck${color}${label} bei ${fmt([s.x, s.y])}, ${r0(s.w)}×${r0(s.h)}${where}`;
    case "circle":
      return `Kreis${color}${label} um ${fmt([s.x, s.y])}, r=${r0(s.r)}${where}`;
    case "ellipse":
      return `Ellipse${color}${label} um ${fmt([s.x, s.y])}${where}`;
    case "line":
      return `${s.arrow && s.arrow !== "none" ? "Pfeil" : "Linie"}${color}${label} von ${endText(s.from)} nach ${endText(s.to)}${where}`;
    case "path":
      return `Linienzug${color} mit ${s.points.length} Punkten${where}`;
    case "polygon":
      return `Vieleck${color}${label} ${s.points.map(fmt).join(" ")}${where}`;
    case "arc":
      return `Winkel/Bogen${label} um ${fmt([s.x, s.y])} von ${r0(s.start)}° bis ${r0(s.end)}°${where}`;
    case "text":
      return `Text "${displayText(s)}" bei ${fmt([s.x, s.y])}${where}`;
    case "math":
      return `Formel ${s.latex} bei ${fmt([s.x, s.y])}${where}`;
    case "icon":
      return `Symbol ${s.name} bei ${fmt([s.x, s.y])}${where}`;
    case "code":
      return `Code bei ${fmt([s.x, s.y])}: ${s.text}`;
    case "table":
      return `Tabelle bei ${fmt([s.x, s.y])}: ${[s.columns, ...s.rows].map((r) => r.join(" | ")).join("; ")}`;
    case "axes":
      return `Koordinatensystem x ${s.xRange.join(" bis ")}, y ${s.yRange.join(" bis ")}, Fläche ${fmt([s.x, s.y])} ${r0(s.w)}×${r0(s.h)}`;
    case "curve":
      return `Kurve ${s.fn}${s.params ? ` (${Object.entries(s.params).map(([k, v]) => `${k}=${v}`).join(", ")})` : ""}${label}${where}`;
    case "point":
      return `Punkt${label} bei ${s.on ? `x=${s.x} auf ${s.on}` : fmt([s.x, s.y])}${where}`;
    case "spring":
      return `Feder von ${endText(s.from)} nach ${endText(s.to)}`;
    case "group":
      return `Gruppe bei ${fmt([s.x, s.y])}${s.rotate ? `, gedreht ${r0(s.rotate)}°` : ""} mit ${s.children.join(", ")}`;
  }
}

/** Alles, was über alle Schritte hinweg im Bild ist: Grundlage für einen ruhigen Bildausschnitt. */
export function canvasExtent(frames: readonly CanvasFrame[]): Box {
  let x0 = 0;
  let y0 = 0;
  let x1 = CANVAS_W;
  let y1 = CANVAS_H;
  for (const f of frames) {
    const byId = new Map(f.end.map((s) => [s.id, s]));
    const get: Lookup = (id) => byId.get(id);
    for (const s of f.end) {
      if (s.parent || (s.type === "axes" && s.hidden)) continue;
      const b = bounds(s, get);
      if (!Number.isFinite(b.x + b.y + b.w + b.h)) continue;
      // Nur, was nicht weit draußen liegt: Ausreißer sollen das Bild nicht winzig machen.
      x0 = Math.max(-CANVAS_W * 0.25, Math.min(x0, b.x - 10));
      y0 = Math.max(-CANVAS_H * 0.25, Math.min(y0, b.y - 10));
      x1 = Math.min(CANVAS_W * 1.25, Math.max(x1, b.x + b.w + 10));
      y1 = Math.min(CANVAS_H * 1.25, Math.max(y1, b.y + b.h + 10));
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
