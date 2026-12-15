import { describe, expect, it } from "vitest";
import { bounds, CanvasState, cleanAnim, cleanColor, cleanShape, describeShape, lintCanvas, planCanvas, type Shape } from "../src/canvas.js";
import { cleanScene, cleanSteps } from "../src/model.js";

const warns = () => {
  const list: string[] = [];
  return { list, warn: (m: string) => void list.push(m) };
};
const shapes = (raw: unknown[]) => {
  const w = warns();
  const out: Shape[] = [];
  for (const r of raw) cleanShape(r, "T", w.warn, out);
  return { out, warnings: w.list };
};
const steps = (list: object[]) => {
  const r = cleanSteps(list.map((s, i) => ({ id: `s${i + 1}`, say: "Satz.", ...s })));
  return r.value;
};
const plan = (list: object[]) => {
  const w = warns();
  return { frames: planCanvas(steps(list), w.warn), warnings: w.list };
};
const byId = (list: Shape[], id: string) => list.find((s) => s.id === id)!;

describe("Zeichenfläche: Formen bereinigen", () => {
  it("nimmt alle Formtypen an und versteht gängige andere Schreibweisen", () => {
    const { out, warnings } = shapes([
      { type: "rect", id: "a", x: 10, y: 20, w: 100, h: 50, text: "A", color: "blau" },
      { type: "box", id: "b", x: "10", y: 20, width: 80, height: 40 },
      { type: "kreis", id: "c", cx: 100, cy: 100, radius: 20, fill: "solid" },
      { type: "arrow", id: "d", from: "a", to: [300, 200] },
      { type: "polygon", id: "e", points: [0, 0, 100, 0, 50, 80] },
      { type: "angle", id: "f", x: 0, y: 0, r: 30, start: 0, end: 90, text: "α" },
      { type: "label", id: "g", x: 1, y: 2, text: "Hallo", size: 30 },
      { type: "formula", id: "h", x: 1, y: 2, latex: "a^2" },
      { type: "icon", id: "i", x: 1, y: 2, name: "server" },
      { type: "axes", id: "k", x: 100, y: 50, w: 400, h: 300, xRange: [-3, 3], yRange: [0, 9] },
      { type: "curve", id: "l", in: "k", fn: "a*x^2", params: { a: 1 } },
      { type: "point", id: "m", on: "l", x: 2 },
      { type: "spring", id: "n", from: [0, 0], to: [0, 100] },
      { type: "code", id: "o", x: 0, y: 0, text: "x = 1\nprint(x)", highlightLines: [2] },
      { type: "table", id: "p", x: 0, y: 0, columns: ["a", "b"], rows: [["1", "2"]] },
    ]);
    expect(warnings).toEqual([]);
    expect(out.map((s) => s.type)).toEqual(["rect", "rect", "circle", "line", "polygon", "arc", "text", "math", "icon", "axes", "curve", "point", "spring", "code", "table"]);
    expect(byId(out, "a")).toMatchObject({ color: "blue", text: "A" });
    expect(byId(out, "d")).toMatchObject({ from: "a", to: [300, 200], arrow: "end" });
    expect(byId(out, "e")).toMatchObject({ points: [[0, 0], [100, 0], [50, 80]] });
    expect(byId(out, "g")).toMatchObject({ type: "text", size: 30 });
  });

  it("überspringt Unbrauchbares mit verständlicher Warnung", () => {
    const { out, warnings } = shapes([
      { type: "stern", id: "x" },
      { type: "rect", x: 1, y: 1, w: 1, h: 1 },
      { type: "rect", id: "r", x: 1, y: 1 },
      { type: "curve", id: "c", fn: "x^2" },
      { type: "axes", id: "k", x: 0, y: 0, w: 100, h: 100, xRange: [0, 1], yRange: [0, 1] },
      { type: "curve", id: "c2", in: "k", fn: "x+" },
      { type: "curve", id: "c3", in: "k", fn: "a*x" },
      { type: "icon", id: "i", x: 0, y: 0, name: "constructor" },
      { type: "rect", id: "farbe", x: 0, y: 0, w: 1, h: 1, color: "regenbogen" },
    ]);
    expect(out.map((s) => s.id)).toEqual(["k", "farbe"]);
    expect(warnings.join("\n")).toMatch(/unbekannter Formtyp "stern"/);
    expect(warnings.join("\n")).toMatch(/rect ohne id/);
    expect(warnings.join("\n")).toMatch(/"w" fehlt/);
    expect(warnings.join("\n")).toMatch(/braucht "in"/);
    expect(warnings.join("\n")).toMatch(/Term "x\+" nicht lesbar/);
    expect(warnings.join("\n")).toMatch(/"a" ist nicht erlaubt/);
    expect(warnings.join("\n")).toMatch(/Symbol "constructor"/);
    expect(warnings.join("\n")).toMatch(/Farbe "regenbogen"/);
  });

  it("Farben: Palette, deutsche Namen, Hex", () => {
    const w = warns();
    expect(cleanColor("Grün", "", w.warn)).toBe("green");
    expect(cleanColor("#ABC", "", w.warn)).toBe("#aabbcc");
    expect(cleanColor("#12ab34", "", w.warn)).toBe("#12ab34");
    expect(cleanColor("__proto__", "", w.warn)).toBeNull();
    expect(w.list).toHaveLength(1);
  });

  it("macht Gruppen flach und liest die flache Form wieder ein (gespeicherte Szenen)", () => {
    const { out } = shapes([
      { type: "group", id: "pendel", x: 480, y: 60, children: [{ type: "line", id: "faden", from: [0, 0], to: [0, 200] }, { type: "circle", id: "kugel", x: 0, y: 200, r: 20 }] },
    ]);
    expect(out.map((s) => [s.id, s.parent])).toEqual([["pendel", undefined], ["faden", "pendel"], ["kugel", "pendel"]]);
    expect(byId(out, "pendel")).toMatchObject({ children: ["faden", "kugel"] });
    const again = shapes(JSON.parse(JSON.stringify(out)));
    expect(again.warnings).toEqual([]);
    expect(again.out).toEqual(out);
  });

  it("Animationen: Verben, Kurzformen und Grenzen", () => {
    const w = warns();
    expect(cleanAnim({ target: "a", do: "move", to: [1, 2], duration: 1500 }, "", w.warn)).toMatchObject({ target: ["a"], do: "move", to: [1, 2], duration: 1.5 });
    expect(cleanAnim({ target: ["a", "b"], do: "swap" }, "", w.warn)).toMatchObject({ target: ["a"], with: "b" });
    expect(cleanAnim({ targets: "a", action: "fadeOut" }, "", w.warn)).toMatchObject({ do: "fade", to: 0 });
    expect(cleanAnim({ target: "a", do: "rotate", by: 360, repeat: -1, ease: "linear" }, "", w.warn)).toMatchObject({ loop: true, ease: "linear" });
    expect(cleanAnim({ target: "a", do: "explode" }, "", w.warn)).toBeNull();
    expect(cleanAnim({ do: "move", to: [1, 1] }, "", w.warn)).toBeNull();
    expect(w.list).toHaveLength(2);
  });
});

describe("Zeichenfläche: Schritt für Schritt", () => {
  it("baut das Bild auf, merkt sich Änderungen und lässt Abhängiges mit verschwinden", () => {
    const { frames, warnings } = plan([
      { draw: [{ type: "rect", id: "a", x: 0, y: 0, w: 100, h: 50 }, { type: "rect", id: "b", x: 300, y: 0, w: 100, h: 50 }] },
      { draw: [{ type: "arrow", id: "ab", from: "a", to: "b" }, { type: "rect", id: "a", x: 0, y: 100, w: 100, h: 50 }] },
      { hide: ["b"] },
    ]);
    expect(warnings).toEqual([]);
    expect(frames[0]!.entering).toEqual(["a", "b"]);
    expect(frames[1]!.entering).toEqual(["ab"]);
    expect(frames[1]!.before.get("a")).toMatchObject({ y: 0 });
    expect(byId(frames[1]!.end, "a")).toMatchObject({ y: 100 });
    // b weg, und mit b der Pfeil.
    expect(frames[2]!.end.map((s) => s.id)).toEqual(["a"]);
  });

  it("rechnet Bewegungen auf den Endzustand: move to/by, rotate, swap, count, change", () => {
    const { frames, warnings } = plan([
      {
        draw: [
          { type: "rect", id: "a", x: 0, y: 0, w: 60, h: 60, text: "5" },
          { type: "rect", id: "b", x: 100, y: 0, w: 60, h: 60, text: "2" },
          { type: "circle", id: "c", x: 50, y: 300, r: 10 },
          { type: "text", id: "t", x: 400, y: 400, text: "{} m", value: 0 },
          { type: "axes", id: "k", x: 500, y: 50, w: 300, h: 200, xRange: [-2, 2], yRange: [0, 8] },
          { type: "curve", id: "f", in: "k", fn: "a*x^2", params: { a: 1 } },
        ],
      },
      {
        animate: [
          { target: "a", do: "swap", with: "b" },
          { target: "c", do: "move", by: [10, -20] },
          { target: "c", do: "move", by: [5, 5], at: 1 },
          { target: "t", do: "count", to: 42 },
          { target: "f", do: "change", to: { params: { a: 2 } } },
          { target: "b", do: "rotate", to: 45 },
        ],
      },
    ]);
    expect(warnings).toEqual([]);
    const end = frames[1]!.end;
    expect(byId(end, "a")).toMatchObject({ x: 100, y: 0 });
    expect(byId(end, "b")).toMatchObject({ x: 0, y: 0, rotate: 45 });
    expect(byId(end, "c")).toMatchObject({ x: 65, y: 285 });
    expect(byId(end, "t")).toMatchObject({ value: 42 });
    expect(byId(end, "f")).toMatchObject({ params: { a: 2 } });
    // Der Anfang des Schritts ist noch der alte Stand.
    expect(byId(frames[1]!.start, "a")).toMatchObject({ x: 0 });
    expect(frames[1]!.motions.map((m) => m.kind)).toEqual(["swap", "tween", "tween", "tween", "tween", "tween"]);
  });

  it("along: endet am Ende des Wegs, Schleifen am Anfang; Schleifen laufen in späteren Schritten weiter", () => {
    const { frames } = plan([
      {
        draw: [
          { type: "line", id: "weg", from: [100, 100], to: [500, 100] },
          { type: "circle", id: "paket", x: 100, y: 100, r: 8 },
          { type: "circle", id: "bahn", x: 700, y: 300, r: 100, fill: "none" },
          { type: "circle", id: "mond", x: 800, y: 300, r: 10 },
        ],
        animate: [
          { target: "paket", do: "along", path: "weg" },
          { target: "mond", do: "along", path: "bahn", loop: true, duration: 4 },
        ],
      },
      { draw: [{ type: "text", id: "x", x: 10, y: 10, text: "weiter" }] },
      { animate: [{ target: "mond", do: "stop" }] },
    ]);
    expect(byId(frames[0]!.end, "paket")).toMatchObject({ x: 500, y: 100 });
    expect(byId(frames[0]!.end, "mond").x).toBeCloseTo(800);
    expect(frames[1]!.loops.map((l) => l.target)).toEqual(["mond"]);
    expect(frames[2]!.loops.map((l) => l.target)).toEqual(["mond"]);
    expect(frames[2]!.motions.map((m) => m.kind)).toEqual(["stop"]);
    // Nach stop läuft nichts mehr weiter.
    const more = plan([
      { draw: [{ type: "circle", id: "m", x: 0, y: 0, r: 5 }], animate: [{ target: "m", do: "rotate", by: 360, loop: true }] },
      { animate: [{ target: "m", do: "stop" }] },
      { draw: [{ type: "text", id: "t", x: 10, y: 10, text: "x" }] },
    ]);
    expect(more.frames[2]!.loops).toEqual([]);
  });

  it("eine Gruppe dreht sich um ihren Ursprung; Kinder sind einzeln ansprechbar", () => {
    const { frames, warnings } = plan([
      {
        draw: [{ type: "group", id: "p", x: 480, y: 60, rotate: -30, children: [{ type: "line", id: "faden", from: [0, 0], to: [0, 200] }, { type: "circle", id: "kugel", x: 0, y: 200, r: 20 }] }],
        animate: [{ target: "p", do: "rotate", to: 30, loop: true, yoyo: true, duration: 1.2 }],
      },
      { animate: [{ target: "kugel", do: "color", to: "red" }], highlight: ["kugel"] },
    ]);
    expect(warnings).toEqual([]);
    expect(byId(frames[0]!.end, "p")).toMatchObject({ rotate: -30 });
    expect(frames[0]!.motions[0]).toMatchObject({ loop: true, yoyo: true, ease: "sine" });
    expect(frames[1]!.highlight).toEqual(["kugel"]);
    expect(byId(frames[1]!.end, "kugel")).toMatchObject({ color: "red" });
    expect(frames[1]!.loops.map((l) => l.target)).toEqual(["p"]);
  });

  it("warnt bei Zielen, die nicht im Bild sind, und bei Verweisen ins Leere", () => {
    const { frames, warnings } = plan([
      { draw: [{ type: "line", id: "l", from: "gibtsnicht", to: [1, 1] }], animate: [{ target: "nix", do: "pulse" }], highlight: ["auchnicht"] },
    ]);
    expect(frames[0]!.end).toEqual([]);
    expect(warnings.join("\n")).toMatch(/line "l" verweist auf etwas, das nicht im Bild ist \(gibtsnicht\)/);
    expect(warnings.join("\n")).toMatch(/pulse "nix": Ziel ist nicht im Bild/);
    expect(warnings.join("\n")).toMatch(/highlight "auchnicht"/);
  });
});

describe("Zeichenfläche: Prüfen und Beschreiben", () => {
  it("findet Formen außerhalb, Texte übereinander und zu kleine Schrift", () => {
    const { out } = shapes([
      { type: "rect", id: "raus", x: 900, y: 10, w: 200, h: 50 },
      { type: "text", id: "t1", x: 300, y: 300, text: "Hallo Welt" },
      { type: "text", id: "t2", x: 305, y: 302, text: "Hallo Welt" },
      { type: "text", id: "mini", x: 100, y: 500, text: "klein", size: 9 },
      { type: "text", id: "frei", x: 600, y: 300, text: "frei" },
    ]);
    const w = warns();
    lintCanvas(out, "S", w.warn);
    expect(w.list.join("\n")).toMatch(/rect "raus" ragt über den Rand/);
    expect(w.list.join("\n")).toMatch(/"t1" und "t2" liegen übereinander/);
    expect(w.list.join("\n")).toMatch(/"mini" ist mit 9 sehr klein/);
    expect(w.list.join("\n")).not.toMatch(/frei/);
  });

  it("Bereiche in Koordinatensystemen und Gruppen", () => {
    const { out } = shapes([
      { type: "axes", id: "k", x: 100, y: 100, w: 400, h: 200, xRange: [0, 4], yRange: [0, 2] },
      { type: "point", id: "p", in: "k", x: 2, y: 1, r: 5 },
    ]);
    const s = new CanvasState();
    for (const x of out) {
      s.shapes.set(x.id, x);
      s.order.push(x.id);
    }
    expect(bounds(byId(out, "p"), s.get)).toEqual({ x: 295, y: 195, w: 10, h: 10 });
    expect(describeShape(byId(out, "p"))).toBe("Punkt bei 2,1 in k");
  });

  it("eine ganze Szene mit Zeichenfläche kommt unverändert durch die Bereinigung (Speichern und Laden)", () => {
    const scene = {
      topic: "T",
      steps: [
        { id: "s1", say: "A.", draw: [{ type: "group", id: "g", x: 1, y: 2, children: [{ type: "rect", id: "r", x: 0, y: 0, w: 10, h: 10 }] }] },
        { id: "s2", say: "B.", animate: [{ target: "g", do: "move", to: [100, 100] }] },
      ],
    };
    const once = cleanScene(scene);
    expect(once.warnings).toEqual(["Nur 2 Schritte, vorgesehen sind mindestens 4."]);
    const twice = cleanScene(JSON.parse(JSON.stringify(once.value)));
    expect(twice.value).toEqual(once.value);
  });
});
