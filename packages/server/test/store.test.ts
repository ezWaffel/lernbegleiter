import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../player/src/examples.js";
import { cleanScene } from "../../player/src/model.js";
import { PlayerStore } from "../src/store.js";

const scene = () => cleanScene(structuredClone(EXAMPLES[0]!.scene)).value;

describe("PlayerStore", () => {
  it("findet ohne ID nur Player derselben Sitzung", () => {
    const store = new PlayerStore();
    const a = store.create(scene(), "anna");
    expect(store.find(undefined, "anna")?.id).toBe(a.id);
    expect(store.find(undefined, "bernd")).toBeNull();
    expect(store.find(a.id, "bernd")?.id).toBe(a.id);
    expect(store.find("quatsch", "anna")).toBeNull();
  });

  it("gibt Einschübe an den Player weiter, auch nach dem Neuladen", async () => {
    const store = new PlayerStore();
    const p = store.create(scene(), "s");
    const waiting = store.waitForCommand(p.id, 0, 5000);
    const r = store.insert(p, "s3", [{ id: "q1", say: "Antwort." }]);
    expect(r.insertedIds).toEqual(["q1"]);
    expect((await waiting).map((c) => c.type)).toEqual(["insert"]);
    store.insert(p, "q1", [{ id: "q1", say: "Noch eine." }]);
    const all = store.pending(p.id, 0);
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ type: "insert", afterStepId: "q1", steps: [{ id: "q1-2" }] });
    expect(store.pending(p.id, all[0]!.seq)).toHaveLength(1);
  });

  it("hält den alten Player an, wenn ein neuer gezeigt wird", () => {
    const store = new PlayerStore();
    const a = store.create(scene(), "s");
    store.create(scene(), "s");
    expect(store.pending(a.id, 0).map((c) => c.type)).toEqual(["pause"]);
  });

  it("lässt einen offenen Player nach einem Neustart wieder zu", () => {
    const store = new PlayerStore();
    const id = "123e4567-e89b-42d3-a456-426614174000";
    expect(store.restore(id, scene())?.steps).toHaveLength(scene().steps.length);
    expect(store.restore("../kaputt", scene())).toBeNull();
    expect(store.restore("123e4567-e89b-42d3-a456-426614174001", { steps: "nix" })).toBeNull();
  });
});
