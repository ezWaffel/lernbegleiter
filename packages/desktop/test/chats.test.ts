import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chatTitle, ChatStore, record, transcript } from "../src/main/chats.js";

const step = (id: string) => ({ id, say: `Satz ${id}.` });

describe("Gespeicherte Gespräche", () => {
  it("speichert erst, wenn etwas im Gespräch steht, und liest es nach einem Neustart wieder", () => {
    const dir = mkdtempSync(join(tmpdir(), "lb-chats-"));
    let t = 1000;
    const a = new ChatStore(dir, () => t);
    const chat = a.create();
    a.save(chat);
    expect(readdirSync(dir)).toEqual([]);

    record.user(chat, "Erklär mir Bubblesort");
    record.assistant(chat, "m1", "Gern!");
    record.scene(chat, "p1", "Bubblesort", [step("s1"), step("s2")]);
    chat.sessionId = "sess-1";
    a.save(chat);

    // "Neustart": eine neue Instanz auf demselben Ordner.
    const b = new ChatStore(dir, () => t);
    const loaded = b.latest()!;
    expect(loaded.id).toBe(chat.id);
    expect(loaded.title).toBe("Erklär mir Bubblesort");
    expect(loaded.sessionId).toBe("sess-1");
    expect(loaded.items.map((i) => i.kind)).toEqual(["user", "assistant", "scene"]);
    expect(readdirSync(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("listet das zuletzt benutzte Gespräch zuerst und kann löschen", () => {
    const dir = mkdtempSync(join(tmpdir(), "lb-chats-"));
    let t = 1000;
    const s = new ChatStore(dir, () => t);
    const first = s.create();
    record.user(first, "Erstes");
    s.save(first);
    t = 2000;
    const second = s.create();
    record.user(second, "Zweites");
    s.save(second);
    expect(s.list().map((c) => c.title)).toEqual(["Zweites", "Erstes"]);
    t = 3000;
    record.user(first, "Noch eine Frage");
    s.save(first);
    expect(s.list().map((c) => c.title)).toEqual(["Erstes", "Zweites"]);
    s.delete(first.id);
    expect(s.list().map((c) => c.id)).toEqual([second.id]);
    expect(s.load(first.id)).toBeNull();
  });

  it("übergeht kaputte Dateien und lehnt fremde IDs ab", () => {
    const dir = mkdtempSync(join(tmpdir(), "lb-chats-"));
    writeFileSync(join(dir, "kaputt.json"), "{nicht json");
    const s = new ChatStore(dir);
    expect(s.list()).toEqual([]);
    expect(s.load("../../etwas")).toBeNull();
    expect(() => s.delete("../x")).toThrow();
  });

  it("ersetzt eine Antwort, die noch einmal kommt, und übernimmt eingeschobene Schritte", () => {
    const s = new ChatStore(mkdtempSync(join(tmpdir(), "lb-chats-")));
    const chat = s.create();
    record.assistant(chat, "m1", "Hal");
    record.assistant(chat, "m1", "Hallo");
    expect(chat.items).toEqual([{ kind: "assistant", id: "m1", text: "Hallo" }]);
    // Nach einer neuen Frage ist dieselbe ID eine neue Nachricht (andere Sitzung).
    record.user(chat, "Noch was");
    record.assistant(chat, "m1", "Neue Antwort");
    expect(chat.items.map((i) => i.kind)).toEqual(["assistant", "user", "assistant"]);
    chat.items.splice(1);
    record.scene(chat, "p1", "Thema", [step("s1")]);
    expect(record.steps(chat, "p1", [step("s1"), step("a1")])).toBe(true);
    expect(record.steps(chat, "unbekannt", [])).toBe(false);
    expect(chat.items[1]).toMatchObject({ kind: "scene", steps: [{ id: "s1" }, { id: "a1" }] });
  });

  it("macht Titel und eine Erinnerung für Claude", () => {
    expect(chatTitle([])).toBe("Neues Gespräch");
    expect(chatTitle([{ kind: "user", text: "x".repeat(100) }]).length).toBeLessThanOrEqual(60);
    const s = new ChatStore(mkdtempSync(join(tmpdir(), "lb-chats-")));
    const chat = s.create();
    record.user(chat, "Was ist Rekursion?");
    record.scene(chat, "p", "Rekursion", [step("s1")]);
    const text = transcript(chat);
    expect(text).toContain("Lernende/r: Was ist Rekursion?");
    expect(text).toContain('"Rekursion", 1 Schritte');
    expect(transcript(s.create())).toBe("");
  });
});
