/** Was zwischen Hauptprozess und Fenster hin- und hergeht. */
import type { PlayerState, Step } from "@lernbegleiter/player/model";

export type ClaudeState = "starting" | "ready" | "busy" | "offline";

/** "server": nur in der Web-Version, wenn der Lernbegleiter auf dem Rechner nicht erreichbar ist. */
export type ProblemKind = "missing" | "login" | "apikey" | "limit" | "crashed" | "server" | "other";

/** Womit Claude Code arbeitet: mit dem Claude-Abo (Anmeldung in Claude Code) oder einem eigenen API-Schlüssel. */
export type ConnectionMode = "claude-code" | "api-key";

/** Wie es um Claude Code steht: Wird gesucht / Nicht installiert / Nicht angemeldet / Bereit / Fehler. */
export type ClaudeCodeState = "searching" | "missing" | "logged-out" | "ready" | "error";

export interface TaskInfo {
  kind: "install" | "login";
  running: boolean;
  /** Bisherige Ausgabe (bereinigt). */
  output: string;
  ok?: boolean;
  message?: string;
}

export interface ConnectionInfo {
  mode: ConnectionMode;
  platform: string;
  /** Die aktive Verbindung ist benutzbar. */
  ready: boolean;
  claude: {
    state: ClaudeCodeState;
    path?: string;
    version?: string;
    /** settings: gespeicherter Pfad, path: PATH, registry: PATH aus der Registry, known: bekannter Ort. */
    via?: "settings" | "path" | "registry" | "known" | "override";
    /** Findet ein neues Terminal claude? `null`: unbekannt. */
    inTerminalPath?: boolean | null;
    /** Der gespeicherte Pfad funktioniert nicht mehr. */
    savedPathFailed?: string;
    /** `null`: Claude Code kann es nicht sagen (ältere Version). */
    loggedIn?: boolean | null;
    message?: string;
  };
  apiKey: {
    stored: boolean;
    /** Zum Beispiel "sk-ant-…AbCd". */
    masked?: string;
    /** Gespeichert, aber hier nicht lesbar (zum Beispiel in der Desktop-App gespeichert). */
    readable: boolean;
  };
  installMethods: { id: "script" | "winget"; label: string; shown: string }[];
  task: TaskInfo | null;
}

export type ConnectionEvent = { type: "info"; info: ConnectionInfo } | { type: "output"; kind: TaskInfo["kind"]; text: string };

export interface ActionResult {
  ok: boolean;
  message?: string;
  info: ConnectionInfo;
}

export type ChatEvent =
  | { type: "status"; state: ClaudeState }
  /** Ein Stück Text, das Claude gerade schreibt. */
  | { type: "text-delta"; messageId: string; text: string }
  /** Der fertige Text einer Nachricht (ersetzt die Stücke). */
  | { type: "text"; messageId: string; text: string }
  | { type: "tool"; toolId: string; name: string; phase: "start" | "progress" | "done"; steps?: number; isError?: boolean; detail?: string }
  | { type: "turn-end"; ok: boolean; error?: string }
  | { type: "problem"; kind: ProblemKind; message: string };

export type PlayerCommand =
  | { seq: number; type: "insert"; afterStepId: string; steps: Step[] }
  | { seq: number; type: "pause_for_answer" }
  | { seq: number; type: "pause" };

export interface ShowScene {
  playerId: string;
  topic: string;
  steps: Step[];
}

/** Ein Eintrag im gespeicherten Gespräch: nur, was man im Chat sieht. */
export type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; id: string; text: string }
  | { kind: "scene"; playerId?: string; topic: string; steps: Step[] };

export interface ChatSummary {
  id: string;
  title: string;
  /** Millisekunden seit 1970. */
  updatedAt: number;
}

export interface SavedChat extends ChatSummary {
  createdAt: number;
  /** Die Sitzung von Claude Code, um das Gespräch fortzusetzen. */
  sessionId?: string;
  items: ChatItem[];
}

export interface DesktopApi {
  /** Schickt `text` an Claude; im Verlauf gespeichert wird `shown` (ohne den Player-Stand davor). */
  send(text: string, shown?: string): Promise<void>;
  /** Startet Claude für das aktuelle Gespräch neu ("Erneut versuchen"). */
  reset(): Promise<void>;
  /** Das Gespräch, das gerade offen ist (nach dem Start: das zuletzt benutzte). */
  currentChat(): Promise<SavedChat>;
  listChats(): Promise<ChatSummary[]>;
  openChat(id: string): Promise<SavedChat | null>;
  newChat(): Promise<SavedChat>;
  deleteChat(id: string): Promise<void>;
  /** Meldet eine gespeicherte Erklärung wieder beim Server an, damit Claude Antworten einschieben kann. */
  restoreScene(playerId: string, scene: { topic: string; steps: Step[] }): Promise<boolean>;
  report(playerId: string, state: PlayerState, question?: string): void;
  openExternal(url: string): void;
  onChat(listener: (event: ChatEvent) => void): void;
  onShow(listener: (scene: ShowScene) => void): void;
  onCommand(listener: (playerId: string, command: PlayerCommand) => void): void;

  // Einstellungen > Verbindungen
  connection(): Promise<ConnectionInfo>;
  /** Sucht Claude Code neu (und prüft die Anmeldung). */
  rescan(): Promise<ConnectionInfo>;
  setClaudePath(path: string): Promise<ActionResult>;
  /** Nur in der Desktop-App: Dateiauswahl des Systems. Gibt den gewählten Pfad zurück (noch nicht übernommen). */
  pickClaudePath?: () => Promise<string | null>;
  install(method: string): Promise<ActionResult>;
  login(): Promise<ActionResult>;
  /** Eine Zeile an die laufende Anmeldung (falls Claude Code nach einem Code fragt). */
  taskInput(text: string): Promise<void>;
  cancelTask(): Promise<void>;
  addToPath(): Promise<ActionResult>;
  saveApiKey(key: string): Promise<ActionResult>;
  deleteApiKey(): Promise<ActionResult>;
  setMode(mode: ConnectionMode): Promise<ActionResult>;
  onConnection(listener: (event: ConnectionEvent) => void): void;
  /** Nur für Tests: Ton aus. */
  muted: boolean;
}
