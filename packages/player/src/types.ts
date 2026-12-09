/** Das Szenen-Format. Ausführlich erklärt in SCHEMA.md, als Zod-Schema in schema.ts. */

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
  /** Neu einzublendende (oder zu ändernde) Elemente. */
  show?: SceneElement[];
  /** IDs der Elemente, die verschwinden. */
  hide?: string[];
  /** IDs der Elemente, die in diesem Schritt hervorgehoben sind. */
  highlight?: string[];
  /** Kurzer Text unten im Bild, höchstens 60 Zeichen. */
  note?: string;
}

export type SceneElement = BoxElement | ArrowElement | LabelElement | FormulaElement | CodeElement | TableElement;

export interface BoxElement {
  type: "box";
  id: string;
  label: string;
  group?: string;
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
  visible: { id: string; type: ElementType; text: string }[];
  highlighted: string[];
  steps: { id: string; inserted: boolean }[];
  muted: boolean;
  /** Lautstärke von 0 bis 1 (unabhängig von muted). */
  volume: number;
  rate: Rate;
  /** true, wenn der Player wegen einer Frage angehalten wurde. */
  waitingForAnswer: boolean;
}
