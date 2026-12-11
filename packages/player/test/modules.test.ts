import { describe, expect, it } from "vitest";
import { ICON_SHAPES } from "../src/icons.js";
import { axisNumber, layoutVisual, planPlot, planSequence, type LayoutOptions, type Metrics } from "../src/layout.js";
import { compileExpression, expressionError } from "../src/mathexpr.js";
import { cleanElement, cleanQuiz, cleanScene, cleanSteps, computeVisual, describeElement, ICON_NAMES, type PlotElement, type SequenceElement } from "../src/model.js";
import { ElementSchema, PlotSchema, QuizSchema, SequenceSchema, StepSchema, strictIssues, toJsonSchema } from "../src/schema.js";

const metrics: Metrics = { text: (t) => t.length * 7.5, formula: () => ({ w: 120, h: 50 }) };
const options = (narrow = false): LayoutOptions => ({ direction: "RIGHT", panel: "below", narrow, rows: new Set() });
const clean = (raw: unknown) => {
  const warnings: string[] = [];
  return { el: cleanElement(raw, "Schritt 1", (m) => warnings.push(m)), warnings };
};

describe("Rechner für Funktionsterme", () => {
  const f = (src: string, x: number) => compileExpression(src)(x);

  it("rechnet mit Punkt vor Strich, Potenzen und Klammern", () => {
    expect(f("x^2 - 2", 3)).toBe(7);
    expect(f("2 + 3 * x", 2)).toBe(8);
    expect(f("(x + 1)^2", 2)).toBe(9);
    expect(f("2^3^2", 0)).toBe(512);
    expect(f("-x^2", 3)).toBe(-9);
    expect(f("x / 2 / 2", 8)).toBe(2);
  });

  it("versteht weggelassene Malpunkte, Funktionen und Konstanten", () => {
    expect(f("2x", 4)).toBe(8);
    expect(f("3(x+1)", 1)).toBe(6);
    expect(f("2sin(x)", Math.PI / 2)).toBeCloseTo(2);
    expect(f("sin(x)^2 + cos(x)^2", 0.7)).toBeCloseTo(1);
    expect(f("xsin(x)", Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    expect(f("sqrt(x) + abs(-3)", 16)).toBe(7);
    expect(f("e^(-x)", 0)).toBe(1);
    expect(f("ln(e)", 0)).toBeCloseTo(1);
    expect(f("log(100)", 0)).toBeCloseTo(2);
    expect(f("pi", 0)).toBeCloseTo(Math.PI);
    expect(f("0,5x", 4)).toBe(2);
    expect(f("2·x − 1", 3)).toBe(5);
  });

  it("nimmt f(x) = oder y = davor hin", () => {
    expect(f("f(x) = x + 1", 1)).toBe(2);
    expect(f("y = 2x", 1)).toBe(2);
  });

  it("gibt NaN statt Unendlich oder Fehlern", () => {
    expect(f("1/x", 0)).toBeNaN();
    expect(f("sqrt(x)", -1)).toBeNaN();
    expect(f("ln(x)", 0)).toBeNaN();
  });

  it("lehnt alles ab, was kein Term ist - auch keinen Code", () => {
    for (const bad of ["", "alert(1)", "x; 1", "constructor", "x +", "(x", "2 ** ", "Math.sin(x)", "window", "x".repeat(200), "[1,2].map(x)"]) {
      expect(expressionError(bad), bad).not.toBeNull();
    }
    expect(expressionError("x^2")).toBeNull();
  });

  it("verträgt tiefe Verschachtelung nur bis zu einer Grenze", () => {
    expect(expressionError("(".repeat(60) + "x" + ")".repeat(60))).not.toBeNull();
    expect(expressionError("(((x)))")).toBeNull();
  });
});

describe("Symbole und Farbtöne an Boxen", () => {
  it("behält bekannte Symbole und Töne", () => {
    const { el, warnings } = clean({ type: "box", id: "s", label: "Server", icon: "server", tone: "good" });
    expect(el).toEqual({ type: "box", id: "s", label: "Server", icon: "server", tone: "good" });
    expect(warnings).toEqual([]);
  });

  it("übersetzt andere Schreibweisen", () => {
    expect(clean({ type: "box", id: "d", label: "DB", icon: "Database", tone: "rot" }).el).toMatchObject({ icon: "datenbank", tone: "bad" });
    expect(clean({ type: "box", id: "k", label: "Key", icon: "schlüssel", tone: "Warning" }).el).toMatchObject({ icon: "schluessel", tone: "warn" });
  });

  it("fällt nicht auf eingebaute Objekt-Namen herein", () => {
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      const { el } = clean({ type: "box", id: "x", label: "X", icon: name, tone: name });
      expect(el, name).toEqual({ type: "box", id: "x", label: "X" });
      expect(expressionError(name), name).not.toBeNull();
    }
  });

  it("lässt Unbekanntes weg und behält die Box", () => {
    const { el, warnings } = clean({ type: "box", id: "x", label: "X", icon: "einhorn", tone: "lila" });
    expect(el).toEqual({ type: "box", id: "x", label: "X" });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("einhorn");
  });

  it("hat zu jedem Namen eine Form, und keine Form lädt etwas nach", () => {
    expect(ICON_NAMES.length).toBeGreaterThan(60);
    for (const name of ICON_NAMES) {
      const shape = ICON_SHAPES[name];
      expect(shape, name).toMatch(/^<(path|circle|rect|line|polyline|polygon|ellipse)\b/);
      expect(shape, name).not.toMatch(/href|url\(|<script|on\w+=|style=/i);
    }
  });

  it("macht Boxen mit Symbol breiter", async () => {
    const plain = await layoutVisual({ elements: [{ type: "box", id: "a", label: "Server" }], highlight: [], note: "" }, options(), metrics);
    const icon = await layoutVisual({ elements: [{ type: "box", id: "a", label: "Server", icon: "server" }], highlight: [], note: "" }, options(), metrics);
    expect(icon.boxes.get("a")!.w).toBeGreaterThan(plain.boxes.get("a")!.w);
  });

  it("steht im Werkzeug-Schema als feste Liste", () => {
    const json = JSON.stringify(toJsonSchema(ElementSchema));
    expect(json).toContain('"datenbank"');
    expect(json).toContain('"good"');
  });
});

const handshake = (n: number, extra: Partial<SequenceElement> = {}): SequenceElement => ({
  type: "sequence",
  id: "hs",
  participants: [
    { id: "c", label: "Client", icon: "computer" },
    { id: "s", label: "Server" },
  ],
  messages: [
    { from: "c", to: "s", label: "SYN" },
    { from: "s", to: "c", label: "SYN-ACK", reply: true },
    { from: "c", to: "s", label: "ACK" },
  ].slice(0, n),
  ...extra,
});

describe("Sequenzdiagramme", () => {
  it("passt ins strenge Schema", () => {
    expect(strictIssues(SequenceSchema, handshake(3, { highlightMessages: [2] }))).toEqual([]);
    expect(SequenceSchema.safeParse({ ...handshake(1), participants: [{ id: "a", label: "A" }] }).success).toBe(false);
  });

  it("verwirft Nachrichten an Unbekannte und erlaubt Namen statt IDs", () => {
    const { el, warnings } = clean({
      ...handshake(0),
      messages: [
        { from: "Client", to: "Server", label: "hallo" },
        { from: "c", to: "niemand", label: "weg" },
      ],
    });
    expect((el as SequenceElement).messages).toEqual([{ from: "c", to: "s", label: "hallo" }]);
    expect(warnings[0]).toContain("unbekannte");
  });

  it("braucht mindestens zwei Beteiligte", () => {
    const { el, warnings } = clean({ type: "sequence", id: "x", participants: [{ id: "a", label: "A" }], messages: [] });
    expect(el).toBeNull();
    expect(warnings[0]).toContain("mindestens 2");
  });

  it("kürzt auf höchstens 10 Nachrichten und 5 Beteiligte", () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ from: "c", to: "s", label: `m${i}` }));
    const people = Array.from({ length: 7 }, (_, i) => ({ id: i === 0 ? "c" : i === 1 ? "s" : `p${i}`, label: `P${i}` }));
    const el = clean({ type: "sequence", id: "x", participants: people, messages: many }).el as SequenceElement;
    expect(el.messages).toHaveLength(10);
    expect(el.participants).toHaveLength(5);
  });

  it("wächst nach unten, wenn dieselbe id mit mehr Nachrichten kommt", () => {
    const steps = cleanSteps([
      { id: "a", say: "eins", show: [handshake(1)] },
      { id: "b", say: "zwei", show: [handshake(3)] },
    ]).value;
    const small = planSequence(computeVisual(steps, 0).elements[0] as SequenceElement, false, metrics);
    const big = planSequence(computeVisual(steps, 1).elements[0] as SequenceElement, false, metrics);
    expect(computeVisual(steps, 1).elements).toHaveLength(1);
    expect(big.h).toBeGreaterThan(small.h);
    expect(big.w).toBe(small.w);
    expect(big.rows.map((r) => r.y)).toEqual([...big.rows.map((r) => r.y)].sort((a, b) => a - b));
  });

  it("macht Platz für lange Beschriftungen", () => {
    const short = planSequence(handshake(1), false, metrics);
    const long = planSequence({ ...handshake(0), messages: [{ from: "c", to: "s", label: "eine ziemlich lange Beschriftung" }] }, false, metrics);
    const gap = (p: typeof short) => p.cols[1]!.x - p.cols[0]!.x;
    expect(gap(long)).toBeGreaterThanOrEqual(long.rows[0]!.labelW + 28);
    expect(gap(long)).toBeGreaterThan(gap(short));
  });

  it("beschreibt den Ablauf in Worten", () => {
    expect(describeElement(handshake(2))).toBe("Ablauf zwischen Client, Server: 1. Client -> Server: SYN; 2. Server -> Client: SYN-ACK");
  });
});

const parabel = (extra: Partial<PlotElement> = {}): PlotElement => ({ type: "plot", id: "g", x: [-3, 3], curves: [{ fn: "x^2 - 2" }], ...extra });

describe("Funktionsgraphen", () => {
  it("passt ins strenge Schema", () => {
    expect(strictIssues(PlotSchema, parabel({ points: [{ x: 1.41, label: "Nullstelle" }] }))).toEqual([]);
    expect(PlotSchema.safeParse(parabel({ curves: [] })).success).toBe(false);
  });

  it("versteht die Kurzform fn und verwirft unlesbare Terme", () => {
    const { el, warnings } = clean({ type: "plot", id: "g", x: [3, -3], fn: "x^2" });
    expect(el).toEqual({ type: "plot", id: "g", x: [-3, 3], curves: [{ fn: "x^2" }] });
    expect(warnings).toEqual([]);
    const bad = clean({ type: "plot", id: "g", x: [-1, 1], curves: [{ fn: "alert(1)" }, { fn: "x" }] });
    expect((bad.el as PlotElement).curves).toEqual([{ fn: "x" }]);
    expect(bad.warnings[0]).toContain("nicht lesbar");
  });

  it("lässt einen Graphen ohne lesbare Kurve weg", () => {
    const { el, warnings } = clean({ type: "plot", id: "g", curves: [{ fn: "eval(x)" }] });
    expect(el).toBeNull();
    expect(warnings.at(-1)).toContain("ohne lesbare Kurve");
  });

  it("nimmt [-5, 5], wenn x fehlt oder kaputt ist", () => {
    expect((clean({ type: "plot", id: "g", curves: [{ fn: "x" }] }).el as PlotElement).x).toEqual([-5, 5]);
    const { el, warnings } = clean({ type: "plot", id: "g", x: "breit", curves: [{ fn: "x" }] });
    expect((el as PlotElement).x).toEqual([-5, 5]);
    expect(warnings[0]).toContain("[-5, 5]");
  });

  it("wählt den y-Bereich passend und nimmt die x-Achse mit", () => {
    const plan = planPlot(parabel(), false, metrics);
    const labels = plan.yTicks.map((t) => t.text);
    expect(labels).toContain("0");
    expect(labels).toContain("−2");
    expect(plan.zeroY).not.toBeNull();
    expect(plan.zeroX).toBeCloseTo(plan.area.x + plan.area.w / 2);
  });

  it("zeichnet Polstellen nicht als senkrechte Linie quer durchs Bild", () => {
    const plan = planPlot(parabel({ x: [-2, 2], curves: [{ fn: "1/x" }] }), false, metrics);
    const pieces = plan.curves[0]!.d.split("M").filter(Boolean);
    expect(pieces.length).toBeGreaterThanOrEqual(2);
    // Alle Punkte liegen in der Zeichenfläche.
    const nums = plan.curves[0]!.d.match(/-?\d+(\.\d+)?,-?\d+(\.\d+)?/g)!.map((p) => p.split(",").map(Number));
    for (const [x, y] of nums) {
      expect(x).toBeGreaterThanOrEqual(plan.area.x - 0.1);
      expect(x).toBeLessThanOrEqual(plan.area.x + plan.area.w + 0.1);
      expect(y).toBeGreaterThanOrEqual(plan.area.y - 0.1);
      expect(y).toBeLessThanOrEqual(plan.area.y + plan.area.h + 0.1);
    }
  });

  it("setzt Punkte auf die Kurve und lässt Punkte außerhalb weg", () => {
    const plan = planPlot(parabel({ points: [{ x: 0, label: "Scheitel" }, { x: 50 }] }), false, metrics);
    expect(plan.points).toHaveLength(1);
    const zero = plan.yTicks.find((t) => t.text === "−2")!;
    expect(plan.points[0]!.y).toBeCloseTo(zero.pos);
  });

  it("legt Beschriftungen von Punkten nicht übereinander", () => {
    const plan = planPlot(parabel({ points: [{ x: 0, y: 0, label: "Ursprung" }, { x: 0.2, y: 0.1, label: "daneben" }] }), false, metrics);
    const [a, b] = plan.points.map((p) => p.label!);
    const hit = a!.x < b!.x + b!.w && b!.x < a!.x + a!.w && a!.y < b!.y + b!.h && b!.y < a!.y + a!.h;
    expect(hit).toBe(false);
  });

  it("schreibt Zahlen deutsch", () => {
    expect(axisNumber(-1.5)).toBe("−1,5");
    expect(axisNumber(0.30000000000000004)).toBe("0,3");
    expect(axisNumber(-0)).toBe("0");
  });

  it("legt Graphen als Block an", async () => {
    const layout = await layoutVisual({ elements: [parabel()], highlight: [], note: "" }, options(true), metrics);
    expect(layout.plots.get("g")).toBeDefined();
    expect(layout.blocks.get("g")!.w).toBe(layout.plots.get("g")!.w);
  });
});

describe("Quiz", () => {
  const quiz = { question: "Wie viele?", options: ["Keine", "Eine", "Zwei"], answer: 1, explain: "Weil." };

  it("passt ins strenge Schema, auch an einem Schritt", () => {
    expect(strictIssues(QuizSchema, quiz)).toEqual([]);
    expect(strictIssues(StepSchema, { id: "s1", say: "Frage.", quiz })).toEqual([]);
    expect(QuizSchema.safeParse({ ...quiz, options: ["nur eine"] }).success).toBe(false);
  });

  it("versteht die Antwort auch als Text und kürzt auf vier Antworten", () => {
    const warnings: string[] = [];
    const q = cleanQuiz({ question: "?", options: ["a", "b", "c", "d", "e"], answer: "c" }, "S", (m) => warnings.push(m));
    expect(q).toEqual({ question: "?", options: ["a", "b", "c", "d"], answer: 3 });
    expect(warnings).toHaveLength(1);
  });

  it("lässt ein kaputtes Quiz weg, behält aber den Schritt", () => {
    const r = cleanScene({ topic: "T", steps: [1, 2, 3, 4].map((i) => ({ id: `s${i}`, say: "Hallo.", quiz: i === 4 ? { question: "?", options: ["a", "b"], answer: 7 } : undefined })) });
    expect(r.value.steps).toHaveLength(4);
    expect(r.value.steps[3]!.quiz).toBeUndefined();
    expect(r.warnings.join(" ")).toContain("answer");
  });

  it("hält einen Schritt nur mit Quiz für nicht leer", () => {
    const r = cleanSteps([{ id: "q", quiz }]);
    expect(r.value).toHaveLength(1);
    expect(r.value[0]!.quiz).toEqual(quiz);
  });
});
