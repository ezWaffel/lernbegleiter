import { describe, expect, it } from "vitest";
import { layoutVisual, planTable, type LayoutOptions, type Metrics } from "../src/layout.js";
import { cleanElement, cleanScene, computeVisual, describeElement, type Step, type TableElement } from "../src/model.js";
import { ClassicStepsSchema, SceneSchema, strictIssues, TableSchema, toJsonSchema } from "../src/schema.js";

const table = (extra: Partial<TableElement> = {}): TableElement => ({
  type: "table",
  id: "t",
  columns: ["", "TCP", "UDP"],
  rows: [
    ["Verbindung", "ja", "nein"],
    ["Tempo", "langsamer", "schneller"],
  ],
  ...extra,
});
const clean = (raw: unknown) => {
  const warnings: string[] = [];
  return { el: cleanElement(raw, "Schritt 1", (m) => warnings.push(m)), warnings };
};
/** Feste Zeichenbreite statt echter Schrift: reicht, um das Layout zu prüfen. */
const metrics: Metrics = { text: (t) => t.length * 7.5, formula: () => ({ w: 120, h: 50 }) };
const options = (narrow = false): LayoutOptions => ({ direction: "RIGHT", panel: "below", narrow, rows: new Set() });

describe("Tabellen im strengen Schema", () => {
  it("nimmt eine schlanke Tabelle mit Hervorhebungen an", () => {
    expect(strictIssues(TableSchema, table({ highlightRows: [1], highlightColumns: [2], highlightCells: [[2, 3]] }))).toEqual([]);
  });

  it("verlangt 2-5 Spalten und 1-8 Zeilen", () => {
    expect(TableSchema.safeParse(table({ columns: ["nur eine"] })).success).toBe(false);
    expect(TableSchema.safeParse(table({ columns: ["a", "b", "c", "d", "e", "f"] })).success).toBe(false);
    expect(TableSchema.safeParse(table({ rows: [] })).success).toBe(false);
    expect(TableSchema.safeParse(table({ rows: Array.from({ length: 9 }, () => ["a", "b", "c"]) })).success).toBe(false);
    expect(TableSchema.safeParse(table({ highlightRows: [0] })).success).toBe(false);
  });

  it("erscheint im Werkzeug-Schema mit Beschreibung", () => {
    const json = JSON.stringify(toJsonSchema(ClassicStepsSchema));
    expect(json).toContain('"table"');
    expect(json).toContain("highlightCells");
    expect(json).toContain("wirklich klarer");
  });
});

describe("Tabellen bereinigen (nachsichtig)", () => {
  it("lässt eine gültige Tabelle unverändert", () => {
    const t = table({ highlightRows: [2], highlightCells: [[1, 2]] });
    expect(clean(t)).toEqual({ el: t, warnings: [] });
  });

  it("ergänzt fehlende Zellen, schneidet überzählige ab und macht Zahlen zu Text", () => {
    const { el, warnings } = clean({ type: "table", id: "t", columns: ["x", "x²"], rows: [[1, 1], [2], [3, 9, 27]] });
    expect(el).toEqual({ type: "table", id: "t", columns: ["x", "x²"], rows: [["1", "1"], ["2", ""], ["3", "9"]] });
    expect(warnings.join()).toMatch(/mehr Zellen als Spalten/);
  });

  it("versteht Zeilen als Objekte und als JSON-Text", () => {
    const { el } = clean({ type: "table", id: "t", columns: '["Name", "Alter"]', rows: [{ Name: "Ada", Alter: 36 }, '["Alan", "41"]'] });
    expect((el as TableElement).rows).toEqual([
      ["Ada", "36"],
      ["Alan", "41"],
    ]);
  });

  it("kürzt zu große Tabellen und verwirft Hervorhebungen außerhalb", () => {
    const { el, warnings } = clean({
      type: "table",
      id: "t",
      columns: ["a", "b", "c", "d", "e", "f", "g"],
      rows: Array.from({ length: 12 }, (_, i) => [`z${i}`]),
      highlightRows: [1, 9, 0, "2"],
      highlightColumns: [7],
      highlightCells: [[1, 1], [20, 1], "x", { row: 2, column: 2 }],
    });
    const t = el as TableElement;
    expect(t.columns).toHaveLength(5);
    expect(t.rows).toHaveLength(8);
    expect(t.highlightRows).toEqual([1, 2]);
    expect(t.highlightColumns).toBeUndefined();
    expect(t.highlightCells).toEqual([
      [1, 1],
      [2, 2],
    ]);
    expect(warnings).toHaveLength(2);
  });

  it("überspringt Tabellen ohne Kopfzeile oder ohne Zeilen", () => {
    expect(clean({ type: "table", id: "t", rows: [["a"]] }).el).toBeNull();
    expect(clean({ type: "table", id: "t", columns: ["a", "b"], rows: [["", ""]] }).el).toBeNull();
    expect(clean({ type: "table", id: "t", columns: ["a", "b"] }).warnings.join()).toMatch(/ohne "rows"/);
  });

  it("bricht eine Szene mit kaputter Tabelle nicht ab", () => {
    const r = cleanScene({ topic: "T", steps: [{ id: "s1", say: "x", show: [{ type: "table", id: "t", columns: 5 }, { type: "box", id: "b", label: "B" }] }] });
    expect(r.value.steps[0]!.show).toEqual([{ type: "box", id: "b", label: "B" }]);
  });

  it("beschreibt den Inhalt für Claude und Screenreader", () => {
    expect(describeElement(table())).toBe("Tabelle: - | TCP | UDP; Verbindung | ja | nein; Tempo | langsamer | schneller");
  });
});

describe("Tabellen im Bild", () => {
  it("wächst beim erneuten Zeigen, bleibt an ihrem Platz und kann Ziel von Pfeil und Beschriftung sein", () => {
    const steps: Step[] = [
      { id: "s1", say: "a", show: [{ type: "box", id: "b", label: "B" }, table({ rows: [["a", "b", "c"]] })] },
      { id: "s2", say: "b", show: [table(), { type: "arrow", id: "p", from: "b", to: "t" }, { type: "label", id: "l", text: "neu", near: "t" }], highlight: ["t"] },
      { id: "s3", say: "c", hide: ["t"] },
    ];
    const v1 = computeVisual(steps, 1);
    expect(v1.elements.map((e) => e.id)).toEqual(["b", "t", "p", "l"]);
    expect((v1.elements[1] as TableElement).rows).toHaveLength(2);
    expect(v1.highlight).toEqual(["t"]);
    // Verschwindet die Tabelle, gehen Pfeil und Beschriftung mit.
    expect(computeVisual(steps, 2).elements.map((e) => e.id)).toEqual(["b"]);
  });
});

describe("Tabellen-Layout", () => {
  it("macht Spalten so breit wie ihr Inhalt und Zeilen so hoch wie ihr Text", () => {
    const p = planTable(table(), false, metrics);
    expect(p.cols).toHaveLength(3);
    expect(p.rows).toHaveLength(3);
    expect(p.w).toBe(p.cols.reduce((a, b) => a + b, 0));
    expect(p.h).toBe(p.rows.reduce((a, b) => a + b, 0));
    expect(p.cells[2]![2]).toEqual(["schneller"]);
    expect(p.cols[2]!).toBeGreaterThan(p.cols[1]! - 1);
  });

  it("bleibt schmal genug und bricht langen Text um", () => {
    const long = "ein ziemlich langer Zelleninhalt mit vielen Wörtern";
    const t = table({ columns: ["Merkmal", "Variante A", "Variante B", "Variante C", "Variante D"], rows: [[long, long, long, long, long]] });
    for (const narrow of [false, true]) {
      const p = planTable(t, narrow, metrics);
      expect(p.w).toBeLessThanOrEqual(narrow ? 390 : 680);
      expect(p.cells[1]!.every((lines) => lines.length > 1 && lines.length <= 3)).toBe(true);
      // Jede Zeile passt in ihre Spalte.
      p.cells.forEach((row) => row.forEach((lines, c) => lines.forEach((l) => expect(metrics.text(l, "cell")).toBeLessThanOrEqual(p.cols[c]! - 24))));
    }
  });

  it("legt Tabelle, Box, Pfeil und Beschriftung ohne Überlappung an", async () => {
    const steps: Step[] = [
      { id: "s1", say: "a", show: [{ type: "box", id: "b", label: "Quelle" }, table(), { type: "arrow", id: "p", from: "b", to: "t" }, { type: "label", id: "l", text: "Hinweis", near: "t" }] },
    ];
    const layout = await layoutVisual(computeVisual(steps, 0), options(), metrics);
    const t = layout.blocks.get("t")!;
    const plan = layout.tables.get("t")!;
    expect(t.w).toBe(plan.w);
    expect(t.h).toBe(plan.h);
    const b = layout.boxes.get("b")!;
    const l = layout.labels.get("l")!;
    const apart = (x: { x: number; y: number; w: number; h: number }, y: typeof x) => x.x + x.w <= y.x || y.x + y.w <= x.x || x.y + x.h <= y.y || y.y + y.h <= x.y;
    expect(apart(t, b)).toBe(true);
    expect(apart(t, l)).toBe(true);
    expect(layout.arrows.get("p")!.points.length).toBeGreaterThanOrEqual(2);
  });

  it("stellt eine Tabelle ohne Pfeile unter das übrige Bild", async () => {
    const steps: Step[] = [{ id: "s1", say: "a", show: [{ type: "box", id: "b", label: "Box" }, table()] }];
    const layout = await layoutVisual(computeVisual(steps, 0), options(), metrics);
    expect(layout.blocks.get("t")!.y).toBeGreaterThan(layout.boxes.get("b")!.y + layout.boxes.get("b")!.h);
  });
});
