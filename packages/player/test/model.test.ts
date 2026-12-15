import { describe, expect, it } from "vitest";
import { BROKEN_SCENE } from "../src/examples.js";
import { CLASSIC_EXAMPLES } from "../src/examples-classic.js";
import { cleanScene, cleanSteps, computeVisual, estimateMs, insertSteps, splitSentences, type Step } from "../src/model.js";
import { ClassicStepsSchema, InsertedStepsSchema, SceneSchema, strictIssues, StepsSchema, toJsonSchema } from "../src/schema.js";

const step = (id: string, extra: Partial<Step> = {}): Step => ({ id, say: `Text ${id}.`, ...extra });
const box = (id: string, group?: string) => ({ type: "box" as const, id, label: id, ...(group ? { group } : {}) });
const visibleIds = (steps: Step[], i: number) => computeVisual(steps, i).elements.map((e) => e.id);

const SHARED = new Set(["id", "color", "fill", "stroke", "dash", "opacity", "rotate", "scale", "pivot", "enter", "at", "sentence", "in", "textSize", "bold"]);

describe("Szenen-Validator (streng)", () => {
  it("nimmt die Beispiel-Szenen im alten Format mit dem alten Schema an", () => {
    for (const e of CLASSIC_EXAMPLES) {
      expect(strictIssues(ClassicStepsSchema, e.scene.steps), e.key).toEqual([]);
      expect(e.scene.steps.some((s) => s.id === e.insert.afterStepId)).toBe(true);
    }
  });

  it("verlangt 4 bis 20 Schritte", () => {
    const n = (k: number) => ({ topic: "T", steps: Array.from({ length: k }, (_, i) => step(`s${i}`)) });
    expect(SceneSchema.safeParse(n(3)).success).toBe(false);
    expect(SceneSchema.safeParse(n(4)).success).toBe(true);
    expect(SceneSchema.safeParse(n(20)).success).toBe(true);
    expect(SceneSchema.safeParse(n(21)).success).toBe(false);
  });

  it("lehnt unbekannte Typen, fehlende Felder und zu lange Notizen ab", () => {
    const bad = (s: object) => SceneSchema.safeParse({ topic: "T", steps: [step("a"), step("b"), step("c"), { id: "d", say: "x", ...s }] }).success;
    expect(bad({ draw: [{ type: "hologramm", id: "k" }] })).toBe(false);
    expect(bad({ draw: [{ type: "line", id: "k", from: "a" }] })).toBe(false);
    expect(bad({ draw: [{ type: "rect", id: "k", x: 1, y: 1, w: 10 }] })).toBe(false);
    expect(bad({ animate: [{ do: "zaubern", target: "k" }] })).toBe(false);
    expect(bad({ draw: [{ type: "rect", id: "k", x: 1, y: 1, w: 10, h: 10 }], animate: [{ do: "move", target: "k", to: [5, 5] }] })).toBe(true);
    expect(InsertedStepsSchema.safeParse([]).success).toBe(false);
    const classic = (s: object) => ClassicStepsSchema.safeParse([step("a"), step("b"), step("c"), { id: "d", say: "x", ...s }]).success;
    expect(classic({ show: [{ type: "circle", id: "k" }] })).toBe(false);
    expect(classic({ show: [{ type: "arrow", id: "k", from: "a" }] })).toBe(false);
    expect(bad({ note: "x".repeat(61) })).toBe(false);
    expect(bad({ note: "x".repeat(60) })).toBe(true);
  });

  it("liefert ein JSON-Schema mit Beschreibung an jedem Feld und einem Beispiel", () => {
    const json = toJsonSchema(StepsSchema);
    expect(json.minItems).toBe(4);
    expect(json.maxItems).toBe(20);
    expect(json.examples).toHaveLength(1);
    const missing: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (!node || typeof node !== "object") return;
      const n = node as Record<string, unknown>;
      if (n.properties) {
        for (const [k, v] of Object.entries(n.properties as Record<string, Record<string, unknown>>)) {
          // Was alle Formen kennen, erklärt die Beschreibung von ShapeSchema einmal für alle.
          if (!v.description && v.const === undefined && !SHARED.has(k)) missing.push(`${path}.${k}`);
          walk(v, `${path}.${k}`);
        }
      }
      for (const key of ["items", "oneOf", "anyOf"]) {
        const child = n[key];
        (Array.isArray(child) ? child : [child]).forEach((c, i) => walk(c, `${path}.${key}${i}`));
      }
    };
    walk(json, "steps");
    expect(missing).toEqual([]);
    const text = JSON.stringify(json);
    for (const k of SHARED) if (k !== "id" && k !== "bold") expect(text, k).toMatch(new RegExp(`\\b${k}( \\(|:)`));
    expect(JSON.stringify(json)).not.toContain("$ref");
  });
});

describe("cleanScene (nachsichtig)", () => {
  it("lässt gültige Szenen im alten Format unverändert", () => {
    for (const e of CLASSIC_EXAMPLES) {
      const r = cleanScene(e.scene);
      expect(r.warnings).toEqual([]);
      expect(r.value).toEqual(e.scene);
    }
  });

  it("macht aus einer kaputten Szene Warnungen statt Fehler", () => {
    const r = cleanScene(BROKEN_SCENE);
    expect(r.value.steps).toHaveLength(5);
    expect(new Set(r.value.steps.map((s) => s.id)).size).toBe(5);
    expect(r.warnings.join("\n")).toMatch(/hologramm/);
    expect(r.warnings.join("\n")).toMatch(/kein Objekt/);
  });

  it("wirft bei keinem noch so unsinnigen Wert", () => {
    for (const v of [null, undefined, 3, "x", [], {}, { steps: 5 }, { steps: [null, 1, [], { show: "x" }, { say: 4 }] }, { topic: {}, steps: [{ say: "a", show: [null, { type: "box" }], hide: 7 }] }]) {
      expect(() => cleanScene(v)).not.toThrow();
      const { value } = cleanScene(v);
      value.steps.forEach((_, i) => expect(() => computeVisual(value.steps, i)).not.toThrow());
    }
  });

  it("liest Listen auch, wenn sie als JSON-Text ankommen", () => {
    expect(cleanSteps(JSON.stringify([step("a"), step("b")])).value.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("kürzt lange Notizen und überzählige Schritte", () => {
    const r = cleanScene({ topic: "T", steps: Array.from({ length: 25 }, (_, i) => step(`s${i}`, { note: "x".repeat(90) })) });
    expect(r.value.steps).toHaveLength(20);
    expect(r.value.steps[0]!.note!.length).toBeLessThanOrEqual(60);
  });
});

describe("insertSteps", () => {
  const base = [step("s1"), step("s2"), step("s3"), step("s4")];

  it("fügt direkt hinter dem genannten Schritt ein und verändert das Original nicht", () => {
    const r = insertSteps(base, "s2", [step("q1"), step("q2")]);
    expect(r.steps.map((s) => s.id)).toEqual(["s1", "s2", "q1", "q2", "s3", "s4"]);
    expect(r.insertedIds).toEqual(["q1", "q2"]);
    expect(base).toHaveLength(4);
  });

  it("fügt hinter dem letzten Schritt an", () => {
    expect(insertSteps(base, "s4", [step("q1")]).steps.at(-1)!.id).toBe("q1");
  });

  it("benennt doppelte IDs um, auch bei einer zweiten Nachfrage", () => {
    const first = insertSteps(base, "s2", [step("q1")]);
    const second = insertSteps(first.steps, "s2", [step("q1"), step("s3")]);
    expect(second.steps.map((s) => s.id)).toEqual(["s1", "s2", "q1-2", "s3-2", "q1", "s3", "s4"]);
    expect(second.warnings.length).toBeGreaterThan(0);
  });

  it("fällt bei unbekannter Stelle auf den aktuellen Schritt zurück und warnt", () => {
    const r = insertSteps(base, "gibtsnicht", [step("q1")], "s3");
    expect(r.steps.map((s) => s.id)).toEqual(["s1", "s2", "s3", "q1", "s4"]);
    expect(r.warnings.join()).toMatch(/gibtsnicht/);
  });

  it("überspringt kaputte Schritte", () => {
    expect(insertSteps(base, "s1", ["quatsch", step("q1"), {}]).insertedIds).toEqual(["q1"]);
    expect(insertSteps(base, "s1", null).steps).toHaveLength(4);
  });
});

describe("computeVisual", () => {
  it("baut das Bild über die Schritte auf und räumt wieder ab", () => {
    const s = [
      step("a", { show: [box("x"), box("y")] }),
      step("b", { show: [{ type: "arrow", id: "p", from: "x", to: "y" }, { type: "label", id: "l", text: "t", near: "p" }], highlight: ["p"] }),
      step("c", { hide: ["x"] }),
    ];
    expect(visibleIds(s, 0)).toEqual(["x", "y"]);
    expect(visibleIds(s, 1)).toEqual(["x", "y", "p", "l"]);
    // Mit der Box verschwinden ihr Pfeil und dessen Beschriftung.
    expect(visibleIds(s, 2)).toEqual(["y"]);
    // Hervorhebung gilt nur für ihren Schritt.
    expect(computeVisual(s, 1).highlight).toEqual(["p"]);
    expect(computeVisual(s, 2).highlight).toEqual([]);
  });

  it("tauscht erneut gezeigte Boxen auf ihren Plätzen", () => {
    const s = [step("a", { show: ["5", "1", "4"].map((n) => box(n, "L")) }), step("b", { show: [box("1", "L"), box("5", "L")] }), step("c", { show: [box("4", "L"), box("5", "L")] })];
    expect(visibleIds(s, 1)).toEqual(["1", "5", "4"]);
    expect(visibleIds(s, 2)).toEqual(["1", "4", "5"]);
  });

  it("überspringt Verweise ins Leere mit Warnung, hide ins Leere ohne", () => {
    const warnings: string[] = [];
    const s = [step("a", { show: [box("x"), { type: "arrow", id: "p", from: "x", to: "weg" }], hide: ["nie"], highlight: ["auchnie"] })];
    expect(computeVisual(s, 0, (w) => warnings.push(w)).elements.map((e) => e.id)).toEqual(["x"]);
    expect(warnings).toHaveLength(2);
    expect(warnings.join()).not.toContain("nie\" ist kein");
  });

  it("erlaubt Pfeile vor ihren Boxen und Verweise auf Gruppen", () => {
    const s = [step("a", { show: [{ type: "arrow", id: "p", from: "x", to: "G" }, box("x"), box("y", "G")] })];
    expect(visibleIds(s, 0)).toEqual(["x", "y", "p"]);
  });
});

describe("Sprechtext", () => {
  it("teilt Sätze, aber nicht an Abkürzungen", () => {
    expect(splitSentences("Das ist eins. Und z. B. das hier? Ja!")).toEqual(["Das ist eins.", "Und z. B. das hier?", "Ja!"]);
    expect(splitSentences("  ")).toEqual([]);
  });
  it("teilt sehr lange Sätze, ohne etwas zu verlieren", () => {
    const long = `${"Ein Teilsatz mit einigen Wörtern darin, ".repeat(12)}Ende.`;
    const parts = splitSentences(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join(" ")).toBe(long.trim());
  });
  it("schätzt 150 Wörter pro Minute, mindestens 2 Sekunden", () => {
    expect(estimateMs("eins zwei")).toBe(2000);
    expect(estimateMs(Array(150).fill("wort").join(" "))).toBe(60_000);
    expect(estimateMs(Array(150).fill("wort").join(" "), 1.5)).toBe(40_000);
  });
});
