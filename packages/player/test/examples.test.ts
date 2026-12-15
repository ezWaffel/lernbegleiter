import { describe, expect, it } from "vitest";
import { planCanvas } from "../src/canvas.js";
import { BROKEN_SCENE, EXAMPLES } from "../src/examples.js";
import { cleanScene, cleanSteps, insertSteps, reviewSteps } from "../src/model.js";
import { InsertedStepsBriefSchema, InsertedStepsSchema, SceneSchema, strictIssues } from "../src/schema.js";

describe("Beispiele auf der Zeichenfläche", () => {
  it("gibt es aus allen vier Fächern, mit eindeutigen Schlüsseln", () => {
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(EXAMPLES.map((e) => e.key)).size).toBe(EXAMPLES.length);
    for (const key of ["http", "bubblesort"]) expect(EXAMPLES.some((e) => e.key === key)).toBe(true);
  });

  for (const e of EXAMPLES) {
    describe(e.key, () => {
      it("passt zum strengen Schema, die Nachfrage auch", () => {
        expect(strictIssues(SceneSchema, e.scene)).toEqual([]);
        expect(strictIssues(InsertedStepsSchema, e.insert.steps)).toEqual([]);
        expect(strictIssues(InsertedStepsBriefSchema, e.insert.steps)).toEqual([]);
        expect(e.scene.steps.some((s) => s.id === e.insert.afterStepId)).toBe(true);
      });

      it("lässt sich ohne Warnung bereinigen, planen und prüfen", () => {
        const { value, warnings } = cleanScene(e.scene);
        expect(warnings).toEqual([]);
        expect(value.steps.map((s) => s.id)).toEqual(e.scene.steps.map((s) => s.id));
        const review: string[] = [];
        reviewSteps(value.steps, (m) => void review.push(m));
        expect(review).toEqual([]);
        // Jeder Schritt zeichnet auf der Fläche.
        for (const f of planCanvas(value.steps)) expect(f.end.length).toBeGreaterThan(0);
      });

      it("bleibt beim zweiten Bereinigen gleich (gespeicherte Szenen)", () => {
        const once = cleanScene(e.scene).value;
        const twice = cleanScene(structuredClone(once));
        expect(twice.warnings).toEqual([]);
        expect(twice.value).toEqual(once);
      });

      it("fügt die Nachfrage ohne Warnung ein und räumt danach auf", () => {
        const steps = cleanScene(e.scene).value.steps;
        const r = insertSteps(steps, e.insert.afterStepId, e.insert.steps);
        expect(r.warnings).toEqual([]);
        const review: string[] = [];
        reviewSteps(r.steps, (m) => void review.push(m), new Set(r.insertedIds));
        expect(review).toEqual([]);
        // Nach dem letzten eingeschobenen Schritt ist das Bild wieder wie vorher.
        const frames = planCanvas(r.steps);
        const before = planCanvas(steps)[steps.findIndex((s) => s.id === e.insert.afterStepId)]!;
        const after = frames[r.steps.findIndex((s) => s.id === r.insertedIds.at(-1))]!;
        expect(after.end.map((s) => s.id).sort()).toEqual(before.end.map((s) => s.id).sort());
      });
    });
  }

  it("macht aus der kaputten Szene Warnungen statt Fehler", () => {
    const r = cleanScene(BROKEN_SCENE);
    expect(r.value.steps).toHaveLength(5);
    expect(new Set(r.value.steps.map((s) => s.id)).size).toBe(5);
    const all = r.warnings.join("\n");
    expect(all).toMatch(/hologramm/);
    expect(all).toMatch(/kein Objekt/);
    expect(all).toMatch(/zaubern/);
    expect(() => planCanvas(r.value.steps)).not.toThrow();
  });

  it("bereinigt auch Schritte mit gemischtem Format", () => {
    const r = cleanSteps([...EXAMPLES[0]!.scene.steps, { id: "alt", say: "Altes Format.", show: [{ type: "box", id: "b", label: "Box" }] }]);
    expect(r.value).toHaveLength(EXAMPLES[0]!.scene.steps.length + 1);
  });
});
