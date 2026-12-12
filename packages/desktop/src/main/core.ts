/**
 * Der Kern des Lernbegleiters ohne Fenster: Claude im Hintergrund, der Lernbegleiter-Server und die
 * gespeicherten Gespräche. Die Desktop-App (Electron) und die Web-Version (Browser) benutzen ihn
 * beide; sie unterscheiden sich nur darin, wie sie mit dem Fenster sprechen.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createLernbegleiterServer, PlayerStore } from "@lernbegleiter/server/lib";
import type { PlayerState, Step } from "@lernbegleiter/player/model";
import type { ChatEvent, ChatSummary, ConnectionEvent, PlayerCommand, SavedChat, SendResult, ShowScene } from "../shared.js";
import { prepareAttachments } from "./attachments.js";
import { ChatStore, record, transcript } from "./chats.js";
import { ClaudeSession, SERVER_NAME } from "./claude.js";
import { Connections } from "./connections.js";
import { SecretBox, SettingsStore, type SystemCipher } from "./settings.js";
import { startLocalMcp, type LocalMcp } from "./mcp-http.js";
import { SYSTEM_PROMPT } from "./prompt.js";

/** Was der Kern dem Fenster mitteilt. */
export type CoreMessage =
  | { kind: "chat"; event: ChatEvent }
  | { kind: "show"; scene: ShowScene }
  | { kind: "command"; playerId: string; command: PlayerCommand }
  | { kind: "connection"; event: ConnectionEvent };

export interface CoreOptions {
  /** Datenordner: darin `chats/` (Gespräche) und `claude/` (Arbeitsordner von Claude Code). */
  dataDir: string;
  /** Name der MCP-Konfiguration im Arbeitsordner. Desktop und Web brauchen je eine eigene, weil beide gleichzeitig laufen dürfen. */
  mcpFile?: string;
  model?: string;
  /** Verschlüsselung des Systems für den API-Schlüssel (Desktop-App: Electron safeStorage). */
  cipher?: SystemCipher | null;
  out: (message: CoreMessage) => void;
}

export function isPlayerState(v: unknown): v is PlayerState {
  return typeof v === "object" && v !== null && typeof (v as PlayerState).status === "string" && Array.isArray((v as PlayerState).visible);
}

export class LernbegleiterCore {
  readonly #store: PlayerStore;
  readonly #chats: ChatStore;
  readonly #claude: ClaudeSession;
  readonly #mcp: LocalMcp;
  readonly #out: (message: CoreMessage) => void;
  /** Einstellungen > Verbindungen: wo Claude Code ist und womit es arbeitet. */
  readonly connections: Connections;
  #started = false;
  /** Stand der Verbindung, mit dem Claude zuletzt gestartet wurde. */
  #signature: string | null = null;
  /** Das offene Gespräch. Gespeichert wird es, sobald etwas darin steht. */
  #chat: SavedChat;
  /** Der letzte Stand von Claude, für Fenster, die später dazukommen (Web: neuer Tab, neu geladen). */
  #status: ChatEvent | null = null;
  #problem: ChatEvent | null = null;

  static async create(options: CoreOptions): Promise<LernbegleiterCore> {
    const store = new PlayerStore();
    const mcp = await startLocalMcp(() => createLernbegleiterServer(store, "desktop", { autoplay: true }));
    return new LernbegleiterCore(options, store, mcp);
  }

  private constructor(o: CoreOptions, store: PlayerStore, mcp: LocalMcp) {
    this.#store = store;
    this.#mcp = mcp;
    this.#out = o.out;

    // Claude Code arbeitet in einem leeren eigenen Ordner, mit diesen zwei Dateien.
    const workDir = join(o.dataDir, "claude");
    mkdirSync(workDir, { recursive: true });
    const mcpConfig = join(workDir, o.mcpFile ?? "mcp.json");
    const systemPrompt = join(workDir, "anweisung.md");
    writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: "http", url: mcp.url, headers: { Authorization: `Bearer ${mcp.token}` } } } }, null, 2), { mode: 0o600 });
    writeFileSync(systemPrompt, SYSTEM_PROMPT);

    this.connections = new Connections({
      settings: new SettingsStore(join(o.dataDir, "settings.json")),
      secrets: new SecretBox(o.dataDir, o.cipher ?? null),
      // Nur für Tests: genau dieses Programm, keine Suche.
      override: process.env.LERNBEGLEITER_CLAUDE,
      emit: (event) => {
        this.#out({ kind: "connection", event });
        if (event.type === "info") this.#connectionChanged();
      },
    });

    this.#chats = new ChatStore(join(o.dataDir, "chats"));
    this.#chat = this.#chats.latest() ?? this.#chats.create();

    store.on((event) => {
      if (event.type === "created") {
        this.#out({ kind: "show", scene: { playerId: event.entry.id, topic: event.entry.topic, steps: event.entry.steps } });
        if (record.scene(this.#chat, event.entry.id, event.entry.topic, event.entry.steps)) this.#save();
      } else {
        this.#out({ kind: "command", playerId: event.playerId, command: event.command });
        const entry = event.command.type === "insert" ? store.get(event.playerId) : undefined;
        if (entry && record.steps(this.#chat, event.playerId, entry.steps)) this.#save();
      }
    });

    this.#claude = new ClaudeSession({
      resolve: () => this.connections.resolve(),
      workDir,
      mcpConfig,
      systemPrompt,
      ...(o.model ? { model: o.model } : {}),
      emit: (event: ChatEvent) => {
        if (event.type === "text" && record.assistant(this.#chat, event.messageId, event.text)) this.#save();
        if (event.type === "status") {
          this.#status = event;
          if (event.state !== "offline") this.#problem = null;
        }
        if (event.type === "problem") {
          this.#problem = event;
          // Claude meldet einen Anmeldefehler: die Einstellungen sollen das auch zeigen.
          if (event.kind === "login" && this.connections.info().claude.loggedIn !== false) void this.connections.refresh();
        }
        this.#out({ kind: "chat", event });
      },
      onSession: (sessionId) => {
        if (this.#chat.sessionId === sessionId) return;
        this.#chat.sessionId = sessionId;
        this.#save();
      },
      onResumeFailed: (resending) => {
        const chat = this.#chat;
        delete chat.sessionId;
        // Wird die letzte Frage gleich noch einmal geschickt, gehört sie nicht in die Erinnerung.
        const last = chat.items.findLastIndex((i) => i.kind === "user");
        return transcript(resending && last >= 0 ? { ...chat, items: chat.items.slice(0, last) } : chat);
      },
    });
    this.#claude.setResume(this.#chat.sessionId);
  }

  #save(): void {
    try {
      this.#chats.save(this.#chat);
    } catch (error) {
      console.error("[lernbegleiter] Gespräch nicht gespeichert:", error);
    }
  }

  /** Wechselt zu einem anderen (oder neuen) Gespräch; Claude macht dort weiter, wo es aufgehört hat. */
  #switch(next: SavedChat): SavedChat {
    this.#claude.stop();
    this.#chat = next;
    this.#claude.setResume(next.sessionId);
    this.#claude.start();
    return next;
  }

  /**
   * Hat sich die Verbindung geändert (installiert, angemeldet, anderer Pfad, andere Verbindung), startet
   * Claude neu. Ein erneutes Suchen ohne Änderung lässt ein laufendes Gespräch in Ruhe.
   */
  #connectionChanged(): void {
    if (!this.#started || this.connections.info().claude.state === "searching") return;
    const signature = this.connections.signature();
    if (signature === this.#signature) return;
    const first = this.#signature === null;
    this.#signature = signature;
    if (!first) this.#claude.restart();
  }

  /** Sucht Claude Code und startet es (sobald ein Fenster da ist). */
  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    await this.connections.refresh();
    this.#claude.start();
  }

  /** Der aktuelle Stand für ein Fenster, das gerade dazukommt. */
  snapshot(): ChatEvent[] {
    return [this.#status, this.#problem].filter((e): e is ChatEvent => e !== null);
  }

  send(text: unknown, shown?: unknown, files?: unknown): SendResult {
    const words = typeof text === "string" ? text.slice(0, 20_000) : "";
    const { blocks, infos, errors } = prepareAttachments(files);
    if (!words.trim() && !infos.length) return { files: [], errors, sent: false };
    const visible = (typeof shown === "string" ? shown : words).slice(0, 20_000);
    if (record.user(this.#chat, visible, infos)) this.#save();
    // Nur Dateien, keine Frage: Claude soll trotzdem wissen, dass es losgehen kann.
    const message = words.trim() && (visible.trim() || !infos.length) ? words : `${words}Ich habe dir ${infos.length === 1 ? "eine Datei" : "Dateien"} geschickt. Schau sie dir an und lass uns damit lernen.`;
    // Läuft die erste Suche nach Claude Code noch, wartet die Nachricht darauf.
    void this.connections.whenScanned().then(() => this.#claude.send(message, blocks));
    return { files: infos, errors, sent: true };
  }

  /** "Erneut versuchen": Claude Code neu suchen (vielleicht gerade von Hand installiert) und neu starten. */
  async reset(): Promise<void> {
    await this.connections.refresh();
    this.#signature = this.connections.signature();
    this.#claude.restart();
  }

  currentChat(): SavedChat {
    return this.#chat;
  }

  listChats(): ChatSummary[] {
    return this.#chats.list();
  }

  openChat(id: unknown): SavedChat | null {
    if (typeof id !== "string") return null;
    if (id === this.#chat.id) return this.#chat;
    const found = this.#chats.load(id);
    return found ? this.#switch(found) : null;
  }

  newChat(): SavedChat {
    return this.#chat.items.length ? this.#switch(this.#chats.create()) : this.#chat;
  }

  deleteChat(id: unknown): void {
    if (typeof id !== "string") return;
    try {
      this.#chats.delete(id);
    } catch {
      return;
    }
    if (id === this.#chat.id) this.#switch(this.#chats.create());
  }

  restoreScene(playerId: unknown, scene: unknown): boolean {
    if (typeof playerId !== "string" || !scene || typeof scene !== "object") return false;
    return this.#store.restore(playerId, scene as { topic: string; steps: Step[] }) !== null;
  }

  report(playerId: unknown, state: unknown, question?: unknown): void {
    if (typeof playerId !== "string" || !isPlayerState(state)) return;
    this.#store.report(playerId, state, typeof question === "string" ? question.slice(0, 600) : undefined);
  }

  async close(): Promise<void> {
    this.#claude.stop();
    this.connections.close();
    await this.#mcp.close();
  }
}
