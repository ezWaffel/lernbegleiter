/**
 * Gespeicherte Gespräche: je Gespräch eine JSON-Datei im Datenordner der App (userData/chats).
 * Keine Datenbank. Gespeichert wird, was man im Chat sieht (Fragen, Antworten, Erklärungen), dazu
 * die Sitzungs-ID von Claude Code, damit Claude beim Wiederöffnen weiß, worum es ging.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Step } from "@lernbegleiter/player/model";
import type { AttachmentInfo, ChatItem, ChatSummary, SavedChat } from "../shared.js";

const ID = /^[0-9a-z-]{8,64}$/;
const MAX_ITEMS = 2000;

/** Der Titel eines Gesprächs: der Anfang der ersten Frage, eine Zeile. */
export function chatTitle(items: readonly ChatItem[]): string {
  const first = items.find((i) => i.kind === "user");
  const text = (first?.text || first?.files?.[0]?.name || "").replace(/\s+/g, " ").trim();
  if (!text) return "Neues Gespräch";
  return text.length > 60 ? `${text.slice(0, 57).trimEnd()} …` : text;
}

function isFileInfo(v: unknown): v is AttachmentInfo {
  if (!v || typeof v !== "object") return false;
  const f = v as Record<string, unknown>;
  return typeof f.name === "string" && (f.kind === "pdf" || f.kind === "image" || f.kind === "text") && typeof f.size === "number";
}

function isItem(v: unknown): v is ChatItem {
  if (!v || typeof v !== "object") return false;
  const i = v as Record<string, unknown>;
  if (i.kind === "user") return typeof i.text === "string" && (i.files === undefined || (Array.isArray(i.files) && i.files.every(isFileInfo)));
  if (i.kind === "assistant") return typeof i.text === "string" && typeof i.id === "string";
  if (i.kind === "scene") return typeof i.topic === "string" && Array.isArray(i.steps);
  return false;
}

/** Liest eine Datei vorsichtig: kaputte oder fremde Dateien werden übergangen statt die App zu stören. */
function parse(raw: string): SavedChat | null {
  try {
    const c = JSON.parse(raw) as Partial<SavedChat>;
    if (typeof c.id !== "string" || !ID.test(c.id) || !Array.isArray(c.items)) return null;
    const items = c.items.filter(isItem);
    return {
      id: c.id,
      title: typeof c.title === "string" && c.title ? c.title : chatTitle(items),
      createdAt: typeof c.createdAt === "number" ? c.createdAt : 0,
      updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : 0,
      ...(typeof c.sessionId === "string" && c.sessionId ? { sessionId: c.sessionId } : {}),
      items,
    };
  } catch {
    return null;
  }
}

export class ChatStore {
  readonly dir: string;
  readonly #now: () => number;

  constructor(dir: string, now: () => number = Date.now) {
    this.dir = dir;
    this.#now = now;
    mkdirSync(dir, { recursive: true });
  }

  #file(id: string): string {
    if (!ID.test(id)) throw new Error(`Ungültige Gesprächs-ID: ${id}`);
    return join(this.dir, `${id}.json`);
  }

  /** Ein neues, noch leeres Gespräch. Es wird erst gespeichert, wenn etwas darin steht. */
  create(): SavedChat {
    const t = this.#now();
    return { id: `${t.toString(36)}-${randomUUID().slice(0, 8)}`, title: "Neues Gespräch", createdAt: t, updatedAt: t, items: [] };
  }

  /** Alle gespeicherten Gespräche, das zuletzt benutzte zuerst. */
  list(): ChatSummary[] {
    return this.#all().map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
  }

  #all(): SavedChat[] {
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((n) => n.endsWith(".json"));
    } catch {
      return [];
    }
    const chats: SavedChat[] = [];
    for (const name of names) {
      try {
        const c = parse(readFileSync(join(this.dir, name), "utf8"));
        if (c && c.items.length) chats.push(c);
      } catch {
        /* nicht lesbar: übergehen */
      }
    }
    return chats.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  latest(): SavedChat | null {
    return this.#all()[0] ?? null;
  }

  load(id: string): SavedChat | null {
    try {
      return parse(readFileSync(this.#file(id), "utf8"));
    } catch {
      return null;
    }
  }

  /** Schreibt das Gespräch (leere werden nicht gespeichert). Erst in eine Hilfsdatei, dann umbenennen: so bleibt nie eine halbe Datei liegen. */
  save(chat: SavedChat): void {
    if (!chat.items.length) return;
    if (chat.items.length > MAX_ITEMS) chat.items.splice(0, chat.items.length - MAX_ITEMS);
    chat.updatedAt = this.#now();
    chat.title = chatTitle(chat.items);
    const file = this.#file(chat.id);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(chat));
    renameSync(tmp, file);
  }

  delete(id: string): void {
    rmSync(this.#file(id), { force: true });
  }
}

/** Ändert ein Gespräch so, wie es das Fenster zeigt. Gibt true zurück, wenn sich etwas geändert hat. */
export const record = {
  user(chat: SavedChat, text: string, files: AttachmentInfo[] = []): boolean {
    const t = text.trim();
    if (!t && !files.length) return false;
    chat.items.push({ kind: "user", text: t, ...(files.length ? { files: files.map((f) => ({ ...f })) } : {}) });
    return true;
  },
  /** Der fertige Text einer Antwort. Kommt dieselbe Nachricht noch einmal, wird sie ersetzt. */
  assistant(chat: SavedChat, id: string, text: string): boolean {
    // Nur in der laufenden Antwort suchen: IDs aus früheren Sitzungen können sich wiederholen.
    const turn = chat.items.slice(chat.items.findLastIndex((i) => i.kind === "user") + 1);
    const known = turn.find((i): i is Extract<ChatItem, { kind: "assistant" }> => i.kind === "assistant" && i.id === id);
    if (known) {
      if (known.text === text) return false;
      known.text = text;
    } else {
      if (!text.trim()) return false;
      chat.items.push({ kind: "assistant", id, text });
    }
    return true;
  },
  scene(chat: SavedChat, playerId: string, topic: string, steps: Step[]): boolean {
    chat.items.push({ kind: "scene", playerId, topic, steps });
    return true;
  },
  /** Eingeschobene Schritte: die gespeicherte Erklärung bekommt sie auch, damit sie beim Wiederansehen dabei sind. */
  steps(chat: SavedChat, playerId: string, steps: Step[]): boolean {
    const scene = chat.items.find((i): i is Extract<ChatItem, { kind: "scene" }> => i.kind === "scene" && i.playerId === playerId);
    if (!scene) return false;
    scene.steps = steps;
    return true;
  },
};

/** Für Claude, wenn die alte Sitzung nicht mehr fortgesetzt werden kann: das bisherige Gespräch in Kurzform. */
export function transcript(chat: SavedChat, max = 6000): string {
  const lines = chat.items.map((i) =>
    i.kind === "user" ? `Lernende/r: ${i.text}${i.files?.length ? ` [hat Dateien geschickt: ${i.files.map((f) => f.name).join(", ")}; ihr Inhalt ist nicht mehr da]` : ""}` : i.kind === "assistant" ? `Du: ${i.text}` : `(Du hast eine Erklärung gezeigt: "${i.topic}", ${i.steps.length} Schritte)`,
  );
  let text = lines.join("\n");
  if (text.length > max) text = `…\n${text.slice(-max)}`;
  return text ? `[Bisheriges Gespräch, zur Erinnerung]\n${text}\n[/Bisheriges Gespräch]\n\n` : "";
}
