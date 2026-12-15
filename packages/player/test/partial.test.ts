import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../src/examples.js";
import { readPartial } from "../src/partial.js";

describe("readPartial (Werkzeug-Eingabe, die noch entsteht)", () => {
  it("liefert Schritt für Schritt genau die fertigen, bei jeder Schnittstelle", () => {
    for (const e of EXAMPLES) {
      const json = JSON.stringify(e.scene);
      let last = 0;
      for (let cut = 0; cut <= json.length; cut++) {
        const r = readPartial(json.slice(0, cut));
        expect(r.items.length).toBeGreaterThanOrEqual(last);
        // Was geliefert wird, ist vollständig und unverändert.
        r.items.forEach((item, i) => expect(item).toEqual(e.scene.steps[i]));
        last = r.items.length;
      }
      const all = readPartial(json);
      expect(all.items).toEqual(e.scene.steps);
      expect(all.itemsDone).toBe(true);
      expect(all.strings.topic).toBe(e.scene.topic);
    }
  });

  it("lässt sich von Klammern und Anführungszeichen in Texten nicht täuschen", () => {
    const json = JSON.stringify({ topic: 'a "}" ]', steps: [{ id: "s1", say: 'x } ] { [ \\" \\\\' }, { id: "s2", say: "ü 😀" }] });
    for (let cut = 0; cut < json.length; cut++) {
      const r = readPartial(json.slice(0, cut));
      for (const item of r.items) expect(["s1", "s2"]).toContain((item as { id: string }).id);
    }
    expect(readPartial(json).items).toHaveLength(2);
  });

  it("wartet bei Zahlen am Ende auf weitere Ziffern und verträgt Leerraum und andere Reihenfolge", () => {
    expect(readPartial('{"steps":[1').items).toEqual([]);
    expect(readPartial('{"steps":[12,').items).toEqual([12]);
    expect(readPartial(' {\n "afterStepId" : "s3" ,\n "steps" : [ {"id":"q1"} ').strings).toEqual({ afterStepId: "s3" });
    expect(readPartial('{"steps":[{"id":"q1"}],"playerId":"p').strings).toEqual({});
    expect(readPartial('{"steps":[{"id":"q1"}],"playerId":"p7"').strings).toEqual({ playerId: "p7" });
  });

  it("wirft bei Unsinn nicht", () => {
    for (const s of ["", "x", "[", '{"steps":"text"}', '{"steps":[}]', '{"a":{"b":[1,2', "{{{", '{"steps":[{"a":1}x']) {
      expect(() => readPartial(s)).not.toThrow();
    }
    expect(readPartial('{"steps":"text"}').items).toEqual([]);
  });
});
