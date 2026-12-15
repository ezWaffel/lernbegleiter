/** Das Szenen-Format. Ausführlich erklärt in SCHEMA.md, als Zod-Schema in schema.ts. */
import type { Anim, Shape } from "./canvas.js";

export interface Scene {
  /** Thema, wird als Titel angezeigt. */
  topic: string;
  /** Mindestens 4, höchstens 20 Schritte. */
  steps: Step[];
}

export interface Step {
  /** Kurz und eindeutig, z. B. "s1". */
  id: string;
  /** Wird vorgelesen: 1-3 Sätze in gesprochener Sprache. */
  say: string;
  /** Formen auf der Zeichenfläche, die neu erscheinen oder sich ändern (gleiche id). */
  draw?: Shape[];
  /** Bewegungen auf der Zeichenfläche. */
  animate?: Anim[];
  /** Ältere Szenen: Elemente mit automatischem Layout. */
  show?: SceneElement[];
  /** IDs der Elemente, die verschwinden. */
  hide?: string[];
  /** IDs der Elemente, die in diesem Schritt hervorgehoben sind. */
  highlight?: string[];
  /** Kurzer Text unten im Bild, höchstens 60 Zeichen. */
  note?: string;
  /** Eine Quizfrage, die nach dem Vorlesen gestellt wird. Der Player wartet auf die Antwort. */
  quiz?: Quiz;
}

export interface Quiz {
  question: string;
  /** 2 bis 4 Antworten. */
  options: string[];
  /** Die richtige Antwort, ab 1 gezählt. */
  answer: number;
  /** Optional: kurze Begründung, die nach der Antwort erscheint. */
  explain?: string;
}

export type SceneElement = BoxElement | ArrowElement | LabelElement | FormulaElement | CodeElement | TableElement | SequenceElement | PlotElement;

/** Bedeutung einer Box: gut, schlecht, Vorsicht, Hinweis. Farben setzt der Player. */
export type Tone = "good" | "bad" | "warn" | "info";

export interface BoxElement {
  type: "box";
  id: string;
  label: string;
  group?: string;
  /** Ein Symbol aus der festen Liste (ICON_NAMES). */
  icon?: string;
  tone?: Tone;
}
export interface ArrowElement {
  type: "arrow";
  id: string;
  from: string;
  to: string;
  label?: string;
}
export interface LabelElement {
  type: "label";
  id: string;
  text: string;
  near: string;
}
export interface FormulaElement {
  type: "formula";
  id: string;
  latex: string;
}
export interface CodeElement {
  type: "code";
  id: string;
  lang: string;
  text: string;
  highlightLines?: number[];
}
/** Eine kleine Tabelle. Zeilen und Spalten werden ab 1 gezählt, die Kopfzeile zählt nicht mit. */
export interface TableElement {
  type: "table";
  id: string;
  /** Kopfzeile: 2 bis 5 Spaltenüberschriften. */
  columns: string[];
  /** 1 bis 8 Zeilen, jede mit so vielen Zellen wie Spalten. */
  rows: string[][];
  highlightRows?: number[];
  highlightColumns?: number[];
  /** Einzelne Zellen als [Zeile, Spalte]. */
  highlightCells?: [number, number][];
}

/** Ein Sequenzdiagramm: Beteiligte nebeneinander, Nachrichten von oben nach unten. */
export interface SequenceElement {
  type: "sequence";
  id: string;
  /** 2 bis 5 Beteiligte. */
  participants: { id: string; label: string; icon?: string }[];
  /** Höchstens 10 Nachrichten in zeitlicher Reihenfolge. from/to sind IDs der Beteiligten. */
  messages: { from: string; to: string; label: string; reply?: boolean }[];
  /** Hervorgehobene Nachrichten, ab 1 gezählt. */
  highlightMessages?: number[];
}

/** Ein Funktionsgraph mit 1 bis 3 Kurven und markierten Punkten. */
export interface PlotElement {
  type: "plot";
  id: string;
  /** Sichtbarer Bereich der x-Achse [von, bis]. */
  x: [number, number];
  /** Optional: Bereich der y-Achse, sonst automatisch. */
  y?: [number, number];
  curves: { fn: string; label?: string }[];
  /** Markierte Punkte. Ohne y liegt der Punkt auf der Kurve `curve` (ab 1, Vorgabe 1). */
  points?: { x: number; y?: number; label?: string; curve?: number }[];
}

export type ElementType = SceneElement["type"];

/** Was nach einem Schritt im Bild zu sehen ist. */
export interface Visual {
  elements: SceneElement[];
  highlight: string[];
  note: string;
}

export type PlayerStatus = "empty" | "ready" | "playing" | "paused" | "ended";
export type Rate = 0.75 | 1 | 1.5;
export type Theme = "auto" | "light" | "dark";

/** Momentaufnahme des Players: wo er steht und was man gerade sieht. */
export interface PlayerState {
  status: PlayerStatus;
  topic: string;
  currentStepId: string | null;
  /** 0-basiert, -1 solange nichts geladen ist. */
  stepIndex: number;
  stepCount: number;
  /** Der Text des aktuellen Schritts. */
  say: string;
  /** Der Satz, der gerade gesprochen wird oder bei dem angehalten wurde. */
  sentence: string;
  note: string;
  visible: { id: string; type: ElementType | Shape["type"]; text: string }[];
  highlighted: string[];
  steps: { id: string; inserted: boolean }[];
  muted: boolean;
  /** Lautstärke von 0 bis 1 (unabhängig von muted). */
  volume: number;
  rate: Rate;
  /** true, wenn der Player wegen einer Frage angehalten wurde. */
  waitingForAnswer: boolean;
  /** Das Quiz des aktuellen Schritts, sobald es gestellt ist. */
  quiz: { stepId: string; question: string; options: string[]; answer: number; chosen: number | null } | null;
}
