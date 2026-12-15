/**
 * Die reine Logik hinter dem Player: Szenen bereinigen, Schritte einschieben, Bildinhalt berechnen.
 * Keine Abhängigkeiten, kein DOM - läuft im Browser und in Node gleich.
 */
import { ICON_SHAPES } from "./icons.js";
import { expressionError } from "./mathexpr.js";
import { cleanCanvasStep, describeShape, lintCanvas, planCanvas } from "./canvas.js";
import type { ArrowElement, BoxElement, ElementType, LabelElement, PlotElement, Quiz, Scene, SceneElement, SequenceElement, Step, TableElement, Tone, Visual } from "./types.js";

export type * from "./types.js";
export * from "./canvas.js";
export { readPartial, type PartialInput } from "./partial.js";

export const ELEMENT_TYPES: readonly ElementType[] = ["box", "arrow", "label", "formula", "code", "table", "sequence", "plot"];
export type IconName = keyof typeof ICON_SHAPES;
export const ICON_NAMES = Object.keys(ICON_SHAPES) as IconName[];
export const TONES: readonly Tone[] = ["good", "bad", "warn", "info"];
export const MAX_PARTICIPANTS = 5;
export const MAX_MESSAGES = 10;
export const MAX_CURVES = 3;
export const MAX_POINTS = 6;
export const MAX_QUIZ_OPTIONS = 4;
export const MAX_TABLE_COLUMNS = 5;
export const MAX_TABLE_ROWS = 8;
export const MIN_STEPS = 4;
export const MAX_STEPS = 20;
export const MAX_NOTE = 60;
/** Obergrenze inklusive eingeschobener Schritte, damit eine Szene nicht ausufert. */
export const MAX_TOTAL_STEPS = 80;

/** Andere Schreibweisen, die Modelle gern verwenden. */
const ICON_ALIASES: Record<string, IconName> = {
  database: "datenbank", db: "datenbank", user: "person", nutzer: "person", users: "gruppe", menschen: "gruppe",
  file: "datei", dokument: "datei", folder: "ordner", lock: "schloss", unlock: "offen", key: "schluessel", "schlüssel": "schluessel",
  clock: "uhr", zeit: "uhr", globe: "internet", web: "internet", welt: "internet", phone: "handy", smartphone: "handy",
  monitor: "computer", pc: "computer", laptop: "computer", rechner: "computer", settings: "zahnrad", einstellungen: "zahnrad",
  check: "ok", richtig: "ok", erfolg: "ok", error: "fehler", falsch: "fehler", x: "fehler", warning: "warnung", achtung: "warnung",
  question: "frage", money: "geld", euro: "geld", home: "haus", brain: "gehirn", book: "buch", lampe: "idee", "glühbirne": "idee",
  sun: "sonne", moon: "mond", water: "wasser", plant: "pflanze", tree: "baum", heart: "herz", fire: "feuer", cpu: "prozessor",
  speicher: "festplatte", disk: "festplatte", car: "auto", truck: "lkw", plane: "flugzeug", map: "karte", pin: "ort",
  music: "musik", image: "bild", foto: "bild", camera: "kamera", search: "suche", chart: "diagramm", tool: "werkzeug",
  package: "paket", list: "liste", loop: "schleife", earth: "erde", rocket: "rakete", school: "schule", message: "nachricht",
  email: "mail", "e-mail": "mail", shield: "schild", sicherheit: "schild", star: "stern", cart: "einkauf", factory: "fabrik",
  leaf: "blatt", animal: "tier", microscope: "mikroskop", flask: "kolben", calendar: "kalender", lightning: "blitz",
  strom: "blitz", energie: "blitz", cell: "zelle", thumbs: "daumen", like: "daumen", wifi: "wlan", network: "netzwerk",
};
const TONE_ALIASES: Record<string, Tone> = {
  good: "good", gut: "good", ok: "good", success: "good", green: "good", "grün": "good", positive: "good", richtig: "good",
  bad: "bad", schlecht: "bad", error: "bad", danger: "bad", red: "bad", rot: "bad", negative: "bad", falsch: "bad", fehler: "bad",
  warn: "warn", warning: "warn", vorsicht: "warn", achtung: "warn", yellow: "warn", gelb: "warn", orange: "warn",
  info: "info", hinweis: "info", blue: "info", blau: "info", neutral: "info",
};

/** Ein Symbolname aus der festen Liste, sonst null (mit Warnung, wenn etwas angegeben war). */
export function cleanIcon(value: unknown, where: string, warn: (m: string) => void): IconName | null {
  const raw = str(value).toLowerCase();
  if (!raw) return null;
  // Nur eigene Schlüssel: "constructor" oder "__proto__" sind keine Symbole.
  if (Object.hasOwn(ICON_SHAPES, raw)) return raw as IconName;
  const alias = Object.hasOwn(ICON_ALIASES, raw) ? ICON_ALIASES[raw] : undefined;
  if (alias) return alias;
  warn(`${where}: Symbol "${raw}" gibt es nicht, weggelassen. Erlaubt: ${ICON_NAMES.join(", ")}.`);
  return null;
}

function cleanTone(value: unknown, where: string, warn: (m: string) => void): Tone | null {
  const raw = str(value).toLowerCase();
  if (!raw) return null;
  const tone = Object.hasOwn(TONE_ALIASES, raw) ? TONE_ALIASES[raw] : undefined;
  if (!tone) warn(`${where}: tone "${raw}" gibt es nicht, weggelassen. Erlaubt: ${TONES.join(", ")}.`);
  return tone ?? null;
}

function num(value: unknown): number | null {
  const v = typeof value === "string" ? Number(value.trim().replace(",", ".")) : value;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Ein Bereich [von, bis] mit von < bis, sonst null. Auch {min, max} und "von bis" werden verstanden. */
function range(value: unknown): [number, number] | null {
  const v = unpack(value);
  const pair = Array.isArray(v) ? v : isDict(v) ? [v.min ?? v.from ?? v.von, v.max ?? v.to ?? v.bis] : [];
  const a = num(pair[0]);
  const b = num(pair[1]);
  if (a === null || b === null || a === b) return null;
  return a < b ? [a, b] : [b, a];
}

export interface Cleaned<T> {
  value: T;
  warnings: string[];
}

type Dict = Record<string, unknown>;

/** Modelle liefern verschachtelte Werte manchmal als JSON-Text. */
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

const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);

function str(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function ids(value: unknown): string[] {
  const v = unpack(value);
  const list = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  return list.map(str).filter(Boolean);
}

/** Prüft ein Element. Unbrauchbares wird mit Warnung übersprungen (null). */
export function cleanElement(raw: unknown, where: string, warn: (m: string) => void): SceneElement | null {
  const el = unpack(raw);
  if (!isDict(el)) {
    warn(`${where}: Element ist kein Objekt, übersprungen.`);
    return null;
  }
  const id = str(el.id);
  const type = str(el.type);
  if (!(ELEMENT_TYPES as readonly string[]).includes(type)) {
    warn(`${where}: unbekannter Element-Typ "${type || "(fehlt)"}", übersprungen. Erlaubt: ${ELEMENT_TYPES.join(", ")}.`);
    return null;
  }
  if (!id) {
    warn(`${where}: ${type} ohne id, übersprungen.`);
    return null;
  }
  const need = (field: string): string | null => {
    // Code behält seine Einrückung, alles andere wird getrimmt.
    const value = field === "text" && type === "code" && typeof el[field] === "string" ? (el[field] as string) : str(el[field]);
    if (value.trim()) return value;
    warn(`${where}: ${type} "${id}" ohne "${field}", übersprungen.`);
    return null;
  };
  switch (type as ElementType) {
    case "box": {
      const box: BoxElement = { type: "box", id, label: str(el.label) || id };
      const group = str(el.group);
      if (group) box.group = group;
      const icon = cleanIcon(el.icon, `${where}: box "${id}"`, warn);
      if (icon) box.icon = icon;
      const tone = cleanTone(el.tone, `${where}: box "${id}"`, warn);
      if (tone) box.tone = tone;
      return box;
    }
    case "arrow": {
      const from = need("from");
      const to = need("to");
      if (!from || !to) return null;
      const label = str(el.label);
      return label ? { type: "arrow", id, from, to, label } : { type: "arrow", id, from, to };
    }
    case "label": {
      const text = need("text");
      const near = need("near");
      return text && near ? { type: "label", id, text, near } : null;
    }
    case "formula": {
      const latex = need("latex");
      return latex ? { type: "formula", id, latex } : null;
    }
    case "code": {
      const text = need("text");
      if (!text) return null;
      const lines = (Array.isArray(el.highlightLines) ? el.highlightLines : [])
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0);
      const base = { type: "code" as const, id, lang: str(el.lang), text: text.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "") };
      return lines.length ? { ...base, highlightLines: lines } : base;
    }
    case "table":
      return cleanTable(el, id, where, warn);
    case "sequence":
      return cleanSequence(el, id, where, warn);
    case "plot":
      return cleanPlot(el, id, where, warn);
  }
}

/** Sequenzdiagramm: Beteiligte und Nachrichten. Nachrichten an Unbekannte fallen mit Warnung weg. */
function cleanSequence(el: Dict, id: string, where: string, warn: (m: string) => void): SequenceElement | null {
  const rawP = unpack(el.participants);
  const people: SequenceElement["participants"] = [];
  for (const raw of Array.isArray(rawP) ? rawP.map(unpack) : []) {
    const p = isDict(raw) ? raw : { id: raw, label: raw };
    const pid = str(p.id) || str(p.label);
    if (!pid || people.some((x) => x.id === pid)) continue;
    const entry: SequenceElement["participants"][number] = { id: pid, label: str(p.label) || pid };
    const icon = cleanIcon(p.icon, `${where}: sequence "${id}"`, warn);
    if (icon) entry.icon = icon;
    people.push(entry);
  }
  if (people.length > MAX_PARTICIPANTS) {
    warn(`${where}: sequence "${id}" hat mehr als ${MAX_PARTICIPANTS} Beteiligte, der Rest entfällt.`);
    people.length = MAX_PARTICIPANTS;
  }
  if (people.length < 2) {
    warn(`${where}: sequence "${id}" braucht mindestens 2 Beteiligte (participants), übersprungen.`);
    return null;
  }
  // Nachrichten dürfen Beteiligte über ID oder Beschriftung ansprechen.
  const who = (ref: unknown) => {
    const r = str(ref);
    return people.find((p) => p.id === r)?.id ?? people.find((p) => p.label.toLowerCase() === r.toLowerCase())?.id ?? null;
  };
  const rawM = unpack(el.messages);
  const messages: SequenceElement["messages"] = [];
  for (const raw of Array.isArray(rawM) ? rawM.map(unpack) : []) {
    if (!isDict(raw)) continue;
    const from = who(raw.from);
    const to = who(raw.to);
    if (!from || !to) {
      warn(`${where}: sequence "${id}": Nachricht "${str(raw.label)}" verweist auf unbekannte Beteiligte ("${str(raw.from)}" -> "${str(raw.to)}"), übersprungen.`);
      continue;
    }
    const m: SequenceElement["messages"][number] = { from, to, label: str(raw.label) };
    if (raw.reply === true || raw.reply === "true") m.reply = true;
    messages.push(m);
  }
  if (messages.length > MAX_MESSAGES) {
    warn(`${where}: sequence "${id}" hat mehr als ${MAX_MESSAGES} Nachrichten, der Rest entfällt.`);
    messages.length = MAX_MESSAGES;
  }
  const seq: SequenceElement = { type: "sequence", id, participants: people, messages };
  const hm = positions(el.highlightMessages, messages.length);
  if (hm.length) seq.highlightMessages = hm;
  return seq;
}

/** Funktionsgraph. Unlesbare Terme fallen mit Warnung weg, ohne lesbaren Term kein Graph. */
function cleanPlot(el: Dict, id: string, where: string, warn: (m: string) => void): PlotElement | null {
  const rawC = unpack(el.curves ?? el.functions);
  const list = Array.isArray(rawC) ? rawC.map(unpack) : [];
  // Kurzform: "fn": "x^2" direkt am Graphen.
  if (!list.length && (el.fn !== undefined || el.function !== undefined)) list.push({ fn: el.fn ?? el.function, label: el.label });
  const curves: PlotElement["curves"] = [];
  for (const raw of list) {
    const c = isDict(raw) ? raw : { fn: raw };
    const fn = str(c.fn ?? c.function ?? c.expr);
    const problem = fn ? expressionError(fn) : "Term fehlt";
    if (problem) {
      warn(`${where}: plot "${id}": Term "${fn}" nicht lesbar (${problem}), übersprungen.`);
      continue;
    }
    const label = str(c.label);
    curves.push(label ? { fn, label } : { fn });
  }
  if (curves.length > MAX_CURVES) {
    warn(`${where}: plot "${id}" hat mehr als ${MAX_CURVES} Kurven, der Rest entfällt.`);
    curves.length = MAX_CURVES;
  }
  if (!curves.length) {
    warn(`${where}: plot "${id}" ohne lesbare Kurve (curves), übersprungen.`);
    return null;
  }
  let x = range(el.x);
  if (!x) {
    if (el.x !== undefined) warn(`${where}: plot "${id}": x ist kein Bereich [von, bis], nehme [-5, 5].`);
    x = [-5, 5];
  }
  const plot: PlotElement = { type: "plot", id, x, curves };
  const y = range(el.y);
  if (y) plot.y = y;
  else if (el.y !== undefined) warn(`${where}: plot "${id}": y ist kein Bereich [von, bis], wird automatisch gewählt.`);
  const rawPts = unpack(el.points);
  const points: NonNullable<PlotElement["points"]> = [];
  for (const raw of Array.isArray(rawPts) ? rawPts.map(unpack) : []) {
    const p: Dict | null = Array.isArray(raw) ? { x: raw[0], y: raw[1] } : isDict(raw) ? raw : null;
    const px = num(p?.x);
    if (!p || px === null) continue;
    const point: NonNullable<PlotElement["points"]>[number] = { x: px };
    const py = num(p.y);
    if (py !== null) point.y = py;
    const label = str(p.label);
    if (label) point.label = label;
    const curve = num(p.curve);
    if (curve !== null && Number.isInteger(curve) && curve >= 1 && curve <= curves.length && curve !== 1) point.curve = curve;
    points.push(point);
  }
  if (points.length > MAX_POINTS) {
    warn(`${where}: plot "${id}" hat mehr als ${MAX_POINTS} Punkte, der Rest entfällt.`);
    points.length = MAX_POINTS;
  }
  if (points.length) plot.points = points;
  return plot;
}

/** Quiz eines Schritts. Unbrauchbares fällt mit Warnung weg, der Schritt bleibt. */
export function cleanQuiz(raw: unknown, where: string, warn: (m: string) => void): Quiz | null {
  const q = unpack(raw);
  if (q === undefined || q === null) return null;
  if (!isDict(q)) {
    warn(`${where}: quiz ist kein Objekt, weggelassen.`);
    return null;
  }
  const question = str(q.question);
  const rawO = unpack(q.options ?? q.answers);
  let options = (Array.isArray(rawO) ? rawO : []).map((o) => str(isDict(o) ? o.text ?? o.label : o)).filter(Boolean);
  if (!question || options.length < 2) {
    warn(`${where}: quiz braucht "question" und mindestens 2 "options", weggelassen.`);
    return null;
  }
  if (options.length > MAX_QUIZ_OPTIONS) {
    warn(`${where}: quiz hat mehr als ${MAX_QUIZ_OPTIONS} Antworten, der Rest entfällt.`);
    options = options.slice(0, MAX_QUIZ_OPTIONS);
  }
  // Die richtige Antwort als Nummer (ab 1) oder als Text.
  let answer = num(q.answer ?? q.correct);
  if (answer === null && typeof (q.answer ?? q.correct) === "string") {
    const i = options.findIndex((o) => o.toLowerCase() === str(q.answer ?? q.correct).toLowerCase());
    if (i >= 0) answer = i + 1;
  }
  if (answer === null || !Number.isInteger(answer) || answer < 1 || answer > options.length) {
    warn(`${where}: quiz ohne gültige "answer" (Nummer der richtigen Antwort, ab 1), weggelassen.`);
    return null;
  }
  const quiz: Quiz = { question, options, answer };
  const explain = str(q.explain ?? q.explanation);
  if (explain) quiz.explain = explain;
  return quiz;
}

/** Positive ganze Zahlen bis `max`, doppelte entfernt. */
function positions(value: unknown, max: number): number[] {
  const v = unpack(value);
  const list = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  return [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= max))];
}

/** Tabellen: Kopfzeile plus Zeilen. Fehlende Zellen werden leer ergänzt, überzählige fallen weg. */
function cleanTable(el: Dict, id: string, where: string, warn: (m: string) => void): TableElement | null {
  const rawColumns = unpack(el.columns);
  let columns = Array.isArray(rawColumns) ? rawColumns.map(str) : [];
  const rawRows = unpack(el.rows);
  const rowList = Array.isArray(rawRows) ? rawRows.map(unpack) : [];
  if (!columns.some(Boolean)) {
    warn(`${where}: table "${id}" ohne "columns", übersprungen.`);
    return null;
  }
  if (columns.length > MAX_TABLE_COLUMNS) {
    warn(`${where}: table "${id}" hat mehr als ${MAX_TABLE_COLUMNS} Spalten, der Rest entfällt.`);
    columns = columns.slice(0, MAX_TABLE_COLUMNS);
  }
  let cut = false;
  let rows = rowList.map((r): string[] => {
    // Manche Modelle schreiben eine Zeile als Objekt mit den Spaltennamen als Schlüssel.
    const cells = Array.isArray(r) ? r.map(str) : isDict(r) ? columns.map((c) => str(r[c])) : [str(r)];
    if (cells.length > columns.length && cells.slice(columns.length).some(Boolean)) cut = true;
    return columns.map((_, i) => cells[i] ?? "");
  });
  rows = rows.filter((r) => r.some(Boolean));
  if (cut) warn(`${where}: table "${id}" hat Zeilen mit mehr Zellen als Spalten, der Überschuss entfällt.`);
  if (!rows.length) {
    warn(`${where}: table "${id}" ohne "rows", übersprungen.`);
    return null;
  }
  if (rows.length > MAX_TABLE_ROWS) {
    warn(`${where}: table "${id}" hat mehr als ${MAX_TABLE_ROWS} Zeilen, der Rest entfällt.`);
    rows = rows.slice(0, MAX_TABLE_ROWS);
  }
  const table: TableElement = { type: "table", id, columns, rows };
  const hr = positions(el.highlightRows, rows.length);
  const hc = positions(el.highlightColumns, columns.length);
  const rawCells = unpack(el.highlightCells);
  const hcell = (Array.isArray(rawCells) ? rawCells : [])
    .map(unpack)
    .flatMap((c): [number, number][] => {
      const [r, k] = Array.isArray(c) ? c.map(Number) : isDict(c) ? [Number(c.row), Number(c.column)] : [];
      return Number.isInteger(r) && Number.isInteger(k) && r! > 0 && k! > 0 && r! <= rows.length && k! <= columns.length ? [[r!, k!]] : [];
    });
  if (hr.length) table.highlightRows = hr;
  if (hc.length) table.highlightColumns = hc;
  if (hcell.length) table.highlightCells = hcell;
  return table;
}

function freshId(wanted: string, used: Set<string>): string {
  let id = wanted;
  for (let n = 2; used.has(id); n++) id = `${wanted}-${n}`;
  used.add(id);
  return id;
}

/** Bereinigt eine Liste von Schritten. Wirft nie; Unbrauchbares fällt mit Warnung weg. */
export function cleanSteps(raw: unknown, usedIds: Iterable<string> = []): Cleaned<Step[]> {
  const warnings: string[] = [];
  const warn = (m: string) => void warnings.push(m);
  const used = new Set(usedIds);
  const list = unpack(raw);
  const steps: Step[] = [];
  if (!Array.isArray(list)) {
    warn("steps ist keine Liste.");
    return { value: steps, warnings };
  }
  list.forEach((item, i) => {
    const s = unpack(item);
    const where = `Schritt ${i + 1}`;
    if (!isDict(s)) {
      warn(`${where}: kein Objekt, übersprungen.`);
      return;
    }
    const showRaw = unpack(s.show);
    const showList = Array.isArray(showRaw) ? showRaw : isDict(showRaw) ? [showRaw] : [];
    if (showRaw !== undefined && showRaw !== null && showList.length === 0 && !Array.isArray(showRaw)) {
      warn(`${where}: "show" ist keine Liste, ignoriert.`);
    }
    const show = showList.map((e) => cleanElement(e, where, warn)).filter((e): e is SceneElement => e !== null);
    const canvas = cleanCanvasStep(s, where, warn);
    const say = str(s.say);
    const hide = ids(s.hide);
    const highlight = ids(s.highlight);
    if (!say && show.length === 0 && canvas.draw.length === 0 && canvas.animate.length === 0 && hide.length === 0 && highlight.length === 0 && !s.quiz) {
      warn(`${where}: leer, übersprungen.`);
      return;
    }
    if (!say) warn(`${where}: "say" fehlt, wird stumm gezeigt.`);
    const wanted = str(s.id) || `s${i + 1}`;
    const id = freshId(wanted, used);
    if (id !== wanted) warn(`${where}: id "${wanted}" gibt es schon, heißt jetzt "${id}".`);
    const step: Step = { id, say };
    if (canvas.draw.length) step.draw = canvas.draw;
    if (canvas.animate.length) step.animate = canvas.animate;
    if (show.length) step.show = show;
    if (hide.length) step.hide = hide;
    if (highlight.length) step.highlight = highlight;
    let note = str(s.note);
    if (note.length > MAX_NOTE) {
      warn(`${where}: note ist länger als ${MAX_NOTE} Zeichen, gekürzt.`);
      note = `${note.slice(0, MAX_NOTE - 1).trimEnd()}…`;
    }
    if (note) step.note = note;
    const quiz = cleanQuiz(s.quiz, where, warn);
    if (quiz) step.quiz = quiz;
    steps.push(step);
  });
  return { value: steps, warnings };
}

/** Bereinigt eine ganze Szene. `value.steps` kann leer sein, dann ist nichts abspielbar. */
export function cleanScene(raw: unknown): Cleaned<Scene> {
  const scene = unpack(raw);
  if (!isDict(scene)) return { value: { topic: "Erklärung", steps: [] }, warnings: ["Die Szene ist kein Objekt."] };
  const { value: steps, warnings } = cleanSteps(scene.steps);
  if (steps.length > MAX_STEPS) {
    warnings.push(`Mehr als ${MAX_STEPS} Schritte, der Rest wird nicht gezeigt.`);
    steps.length = MAX_STEPS;
  } else if (steps.length > 0 && steps.length < MIN_STEPS) {
    warnings.push(`Nur ${steps.length} Schritte, vorgesehen sind mindestens ${MIN_STEPS}.`);
  }
  const topic = str(scene.topic);
  if (!topic) warnings.push("topic fehlt.");
  return { value: { topic: topic || "Erklärung", steps }, warnings };
}

export interface InsertResult {
  steps: Step[];
  insertedIds: string[];
  /** Nach welchem Schritt tatsächlich eingefügt wurde. */
  afterId: string | null;
  warnings: string[];
}

/**
 * Schiebt Schritte hinter `afterId` ein und gibt eine neue Liste zurück. Unbekanntes `afterId`
 * fällt auf `fallbackId` und sonst auf das Ende zurück. Doppelte IDs werden umbenannt.
 */
export function insertSteps(steps: readonly Step[], afterId: string, raw: unknown, fallbackId?: string | null): InsertResult {
  const cleaned = cleanSteps(raw, steps.map((s) => s.id));
  const warnings = cleaned.warnings;
  const room = Math.max(0, MAX_TOTAL_STEPS - steps.length);
  const extra = cleaned.value.slice(0, room);
  if (extra.length < cleaned.value.length) warnings.push(`Eine Szene fasst höchstens ${MAX_TOTAL_STEPS} Schritte, der Rest entfällt.`);
  let at = steps.findIndex((s) => s.id === afterId);
  if (at < 0) {
    at = fallbackId ? steps.findIndex((s) => s.id === fallbackId) : -1;
    if (at < 0) at = steps.length - 1;
    warnings.push(`Schritt "${afterId}" gibt es nicht, eingefügt nach "${steps[at]?.id ?? "(Anfang)"}".`);
  }
  return {
    steps: [...steps.slice(0, at + 1), ...extra, ...steps.slice(at + 1)],
    insertedIds: extra.map((s) => s.id),
    afterId: steps[at]?.id ?? null,
    warnings,
  };
}

/**
 * Was nach Schritt `index` im Bild ist: alle Schritte bis dahin der Reihe nach angewendet.
 * Dadurch ist auch Zurückspringen einfach nur ein anderes Ergebnis derselben Rechnung.
 */
export function computeVisual(steps: readonly Step[], index: number, warn: (m: string) => void = () => {}): Visual {
  let order: string[] = [];
  const byId = new Map<string, SceneElement>();
  const groups = () => new Set([...byId.values()].flatMap((e) => (e.type === "box" && e.group ? [e.group] : [])));
  const exists = (ref: string) => byId.has(ref) || groups().has(ref);

  /** Pfeile und Beschriftungen ohne Ziel verschwinden mit ihrem Ziel. */
  const prune = () => {
    for (let changed = true; changed; ) {
      changed = false;
      for (const e of [...byId.values()]) {
        const ok = e.type === "arrow" ? exists(e.from) && exists(e.to) : e.type === "label" ? exists(e.near) : true;
        if (!ok) {
          byId.delete(e.id);
          changed = true;
        }
      }
    }
    order = order.filter((id) => byId.has(id));
  };

  const last = Math.min(index, steps.length - 1);
  for (let i = 0; i <= last; i++) {
    const step = steps[i]!;
    // Verschwinden. Ein Gruppenname nimmt alle seine Boxen mit. Unbekanntes ist kein Fehler.
    for (const id of step.hide ?? []) {
      if (byId.has(id)) byId.delete(id);
      else for (const e of [...byId.values()]) if (e.type === "box" && e.group === id) byId.delete(e.id);
    }
    // Erneut gezeigte Elemente tauschen untereinander die Plätze, die sie schon hatten.
    const show = step.show ?? [];
    const again = [...new Set(show.map((e) => e.id))].filter((id) => byId.has(id));
    const slots = order.map((id, pos) => (again.includes(id) ? pos : -1)).filter((pos) => pos >= 0);
    again.forEach((id, n) => {
      order[slots[n]!] = id;
    });
    // Erst alles Eigenständige, dann alles, was sich darauf bezieht.
    const solid = show.filter((e) => e.type !== "arrow" && e.type !== "label");
    const tied = show.filter((e): e is ArrowElement | LabelElement => e.type === "arrow" || e.type === "label");
    for (const e of solid) {
      if (!byId.has(e.id)) order.push(e.id);
      byId.set(e.id, e);
    }
    let open = tied;
    while (open.length) {
      const rest: (ArrowElement | LabelElement)[] = [];
      for (const e of open) {
        const ok = e.type === "arrow" ? exists(e.from) && exists(e.to) : e.type === "label" && e.near !== e.id && exists(e.near);
        if (!ok) {
          rest.push(e);
          continue;
        }
        if (!byId.has(e.id)) order.push(e.id);
        byId.set(e.id, e);
      }
      if (rest.length === open.length) {
        for (const e of rest) {
          const ref = e.type === "arrow" ? `"${e.from}" -> "${e.to}"` : `"${e.near}"`;
          warn(`Schritt "${step.id}": ${e.type} "${e.id}" verweist auf etwas, das nicht im Bild ist (${ref}), übersprungen.`);
        }
        break;
      }
      open = rest;
    }
    prune();
  }

  const step = steps[last];
  const highlight: string[] = [];
  for (const id of step?.highlight ?? []) {
    if (byId.has(id)) highlight.push(id);
    else {
      const members = [...byId.values()].filter((e) => e.type === "box" && e.group === id).map((e) => e.id);
      if (members.length) highlight.push(...members);
      else warn(`Schritt "${step!.id}": highlight "${id}" ist nicht im Bild, übersprungen.`);
    }
  }
  return { elements: order.map((id) => byId.get(id)!), highlight: [...new Set(highlight)], note: step?.note ?? "" };
}

/** Kurzer Text, der ein Element beschreibt (für Claude und für Screenreader). */
export function describeElement(e: SceneElement): string {
  switch (e.type) {
    case "box":
      return `${e.label}${e.group ? ` (in ${e.group})` : ""}${e.tone ? ` [${e.tone}]` : ""}`;
    case "arrow":
      return `${e.from} -> ${e.to}${e.label ? `: ${e.label}` : ""}`;
    case "label":
      return `${e.text} (bei ${e.near})`;
    case "formula":
      return e.latex;
    case "code":
      return e.text;
    case "table":
      return `Tabelle: ${[e.columns, ...e.rows].map((r) => r.map((c) => c || "-").join(" | ")).join("; ")}`;
    case "sequence": {
      const name = (pid: string) => e.participants.find((p) => p.id === pid)?.label ?? pid;
      const msgs = e.messages.map((m, i) => `${i + 1}. ${name(m.from)} -> ${name(m.to)}${m.label ? `: ${m.label}` : ""}`);
      return `Ablauf zwischen ${e.participants.map((p) => p.label).join(", ")}${msgs.length ? `: ${msgs.join("; ")}` : ""}`;
    }
    case "plot": {
      const pts = (e.points ?? []).map((p) => `${p.label ? `${p.label} ` : ""}bei x = ${p.x}`);
      return `Graph von ${e.curves.map((c) => (c.label ? `${c.label}: ${c.fn}` : c.fn)).join(" und ")} für x von ${e.x[0]} bis ${e.x[1]}${pts.length ? `; Punkte: ${pts.join(", ")}` : ""}`;
    }
  }
}

/** Ist dieser Schritt einer auf der Zeichenfläche (draw/animate) statt im alten Format? */
const onCanvas = (f: { start: unknown[]; end: unknown[] } | undefined) => Boolean(f && (f.start.length || f.end.length));

/**
 * Prüft alle Schritte, egal in welchem Format: Verweise, Überlappungen, Ränder. `only`: nur Hinweise
 * zu diesen Schritten (etwa den gerade eingeschobenen).
 */
export function reviewSteps(steps: readonly Step[], warn: (m: string) => void, only?: ReadonlySet<string>): void {
  const relevant = (m: string) => !only || [...only].some((id) => m.includes(`Schritt "${id}"`));
  const frames = planCanvas(steps, (m) => relevant(m) && warn(m));
  const seen = new Set<string>();
  steps.forEach((s, i) => {
    if (only && !only.has(s.id)) return;
    // Was über mehrere Schritte stehen bleibt, nur beim ersten Mal melden.
    if (onCanvas(frames[i])) lintCanvas(frames[i]!.end, `Schritt "${s.id}"`, (m) => {
      const key = m.replace(/^Schritt "[^"]*": /, "");
      if (seen.has(key)) return;
      seen.add(key);
      warn(m);
    });
    else computeVisual(steps, i, warn);
  });
}

/** Was nach Schritt `index` im Bild ist, als kurze Beschreibungen (für Claude). */
export function visibleAfter(steps: readonly Step[], index: number): { id: string; type: string; text: string }[] {
  const frame = planCanvas(steps)[index];
  if (onCanvas(frame)) return frame!.end.filter((s) => s.type !== "group").map((s) => ({ id: s.id, type: s.type, text: describeShape(s) }));
  return computeVisual(steps, index).elements.map((e) => ({ id: e.id, type: e.type, text: describeElement(e) }));
}

const ABBREVIATION = /(?:^|[\s(])(?:[a-zäöü]|[A-ZÄÖÜ]|\d+|bzw|usw|ca|evtl|ggf|vgl|inkl|Nr|Dr|Prof|St|bspw|etc|sog|max|min)\.$/;

/** Teilt Text in Sätze. Lange Sätze werden an Kommas geteilt, weil Stimmen sonst abbrechen. */
export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts: string[] = [];
  let current = "";
  for (const piece of clean.split(/(?<=[.!?…:]["“”»)]?)\s+/)) {
    current = current ? `${current} ${piece}` : piece;
    if (ABBREVIATION.test(current) || /:$/.test(current)) continue;
    parts.push(current);
    current = "";
  }
  if (current) parts.push(current);
  return parts.flatMap((s) => {
    if (s.length <= 220) return [s];
    const out: string[] = [];
    let buf = "";
    for (const bit of s.split(/(?<=[,;])\s+/)) {
      if (buf && buf.length + bit.length > 200) {
        out.push(buf);
        buf = bit;
      } else buf = buf ? `${buf} ${bit}` : bit;
    }
    if (buf) out.push(buf);
    return out;
  });
}

export const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** Geschätzte Lesedauer: 150 Wörter pro Minute, mindestens 2 Sekunden. */
export function estimateMs(text: string, rate = 1): number {
  return Math.max(2000, (countWords(text) / 150) * 60_000 / rate);
}
