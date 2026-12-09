/** Was zwischen Hauptprozess und Fenster hin- und hergeht. */
import type { PlayerState, Step } from "@lernbegleiter/player/model";

export type ClaudeState = "starting" | "ready" | "busy" | "offline";

/** "server": nur in der Web-Version, wenn der Lernbegleiter auf dem Rechner nicht erreichbar ist. */
export type ProblemKind = "missing" | "login" | "limit" | "crashed" | "server" | "other";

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
  /** Nur für Tests: Ton aus. */
  muted: boolean;
}
