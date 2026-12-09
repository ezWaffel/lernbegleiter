/**
 * Claude Code im Hintergrund: ein Prozess je Gespräch, Nachrichten als stream-json über stdin,
 * Antworten als stream-json über stdout. Läuft mit dem Abo, mit dem der Nutzer bei Claude Code
 * angemeldet ist - die App selbst braucht keinen API-Schlüssel.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { ChatEvent, ProblemKind } from "../shared.js";

export const TOOLS = ["show_explanation", "insert_steps", "get_player_state"] as const;
export const SERVER_NAME = "lernbegleiter";
const toolName = (t: string) => `mcp__${SERVER_NAME}__${t}`;

export interface Launch {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

/** Findet Claude Code. Fenster-Programme erben oft nicht den PATH der Kommandozeile, daher auch bekannte Orte. */
export function findClaude(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): Launch | null {
  const asNode = (script: string): Launch => ({ command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: "1" } });
  const override = env.LERNBEGLEITER_CLAUDE;
  if (override) return /\.(c|m)?js$/.test(override) ? asNode(override) : { command: override, args: [], env: {} };

  const win = process.platform === "win32";
  const home = env.USERPROFILE ?? env.HOME ?? homedir();
  const dirs = [
    ...(env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean),
    join(home, ".local", "bin"),
    join(home, ".claude", "local"),
    ...(win ? [join(env.APPDATA ?? join(home, "AppData", "Roaming"), "npm")] : ["/opt/homebrew/bin", "/usr/local/bin", join(home, ".npm-global", "bin")]),
  ];
  for (const dir of dirs) {
    if (win) {
      const exe = join(dir, "claude.exe");
      if (exists(exe)) return { command: exe, args: [], env: {} };
      // npm-Installation: claude.cmd. Lieber direkt das Skript mit Node starten als über die Kommandozeile.
      const cli = join(dir, "node_modules", "@anthropic-ai", "claude-code", "cli.js");
      if (exists(join(dir, "claude.cmd")) && exists(cli)) return asNode(cli);
    } else if (exists(join(dir, "claude"))) return { command: join(dir, "claude"), args: [], env: {} };
  }
  return null;
}

/**
 * Die Schalter für Claude Code: nur unsere Werkzeuge, keine eigenen Dateien, kein Rückfragen.
 * Mit `resume` setzt Claude ein früheres Gespräch fort (dafür speichert Claude Code seine Sitzungen).
 */
export function claudeArgs(files: { mcpConfig: string; systemPrompt: string }, model?: string, resume?: string): string[] {
  return [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--tools",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    files.mcpConfig,
    "--allowedTools",
    ...TOOLS.map(toolName),
    "--permission-mode",
    "dontAsk",
    "--system-prompt-file",
    files.systemPrompt,
    ...(resume ? ["--resume", resume] : []),
    ...(model ? ["--model", model] : []),
  ];
}

/** Claude Code findet die Sitzung zum Fortsetzen nicht (gelöscht, anderer Rechner, zu alt). */
export const isMissingSession = (text: string): boolean => /no conversation found|session .*not found|could not (find|resume)|invalid session/i.test(text);

export function classifyError(text: string): ProblemKind {
  if (/log ?in|logged|authenticat|api key|credential|oauth|token (has )?expired/i.test(text)) return "login";
  if (/usage limit|rate limit|limit reached|quota|overloaded|too many requests/i.test(text)) return "limit";
  return "other";
}

const LABELS: Record<string, string> = {
  show_explanation: "Claude zeichnet die Erklärung",
  insert_steps: "Claude schiebt die Antwort in den Player ein",
  get_player_state: "Claude schaut, wo der Player gerade steht",
};
export const toolLabel = (name: string): string => LABELS[name.replace(`mcp__${SERVER_NAME}__`, "")] ?? `Claude benutzt ${name}`;

type Json = Record<string, any>;

/** Übersetzt die Zeilen von Claude Code in Ereignisse für das Fenster. Ohne Prozess, damit es sich prüfen lässt. */
export class StreamParser {
  #messageId = "";
  readonly #toolNames = new Map<string, string>();
  readonly #toolInput = new Map<number, { id: string; json: string; steps: number }>();
  sessionId = "";
  mcpConnected: boolean | null = null;

  line(raw: string): ChatEvent[] {
    let m: Json;
    try {
      m = JSON.parse(raw);
    } catch {
      return [];
    }
    const out: ChatEvent[] = [];
    switch (m.type) {
      case "system":
        if (m.subtype === "init") {
          this.sessionId = m.session_id ?? "";
          const server = (m.mcp_servers as { name: string; status: string }[] | undefined)?.find((s) => s.name === SERVER_NAME);
          this.mcpConnected = server ? server.status === "connected" : null;
          out.push({ type: "status", state: "ready" });
          if (server && server.status !== "connected") out.push({ type: "problem", kind: "other", message: `Die Verbindung zum Player hat nicht geklappt (${server.status}).` });
        }
        break;
      case "stream_event": {
        const e = m.event as Json;
        if (e.type === "message_start") this.#messageId = e.message?.id ?? `m${Date.now()}`;
        else if (e.type === "content_block_start" && e.content_block?.type === "tool_use") {
          const { id, name } = e.content_block as { id: string; name: string };
          this.#toolNames.set(id, name);
          this.#toolInput.set(e.index, { id, json: "", steps: 0 });
          out.push({ type: "tool", toolId: id, name, phase: "start", detail: toolLabel(name) });
        } else if (e.type === "content_block_delta") {
          if (e.delta?.type === "text_delta") out.push({ type: "text-delta", messageId: this.#messageId, text: e.delta.text });
          else if (e.delta?.type === "input_json_delta") {
            const t = this.#toolInput.get(e.index);
            if (t) {
              t.json += e.delta.partial_json ?? "";
              // Wie viele Schritte sind schon geschrieben? Jeder hat genau ein "say".
              const steps = (t.json.match(/"say"\s*:/g) ?? []).length;
              if (steps !== t.steps) {
                t.steps = steps;
                out.push({ type: "tool", toolId: t.id, name: this.#toolNames.get(t.id) ?? "", phase: "progress", steps });
              }
            }
          }
        }
        break;
      }
      case "assistant": {
        const id = (m.message?.id as string | undefined) ?? this.#messageId;
        const text = ((m.message?.content ?? []) as Json[])
          .filter((c) => c.type === "text")
          .map((c) => c.text as string)
          .join("");
        if (text) out.push({ type: "text", messageId: id, text });
        for (const c of (m.message?.content ?? []) as Json[]) if (c.type === "tool_use") this.#toolNames.set(c.id, c.name);
        break;
      }
      case "user":
        for (const c of (m.message?.content ?? []) as Json[]) {
          if (c.type !== "tool_result") continue;
          const result = Array.isArray(c.content) ? c.content.map((x: Json) => x.text ?? "").join("") : String(c.content ?? "");
          out.push({ type: "tool", toolId: c.tool_use_id, name: this.#toolNames.get(c.tool_use_id) ?? "", phase: "done", isError: c.is_error === true, detail: result.slice(0, 600) });
        }
        break;
      case "result": {
        const ok = m.subtype === "success" && !m.is_error;
        const error = ok ? undefined : String(m.result ?? (Array.isArray(m.errors) ? m.errors.join(" ") : m.subtype ?? "Fehler"));
        out.push({ type: "turn-end", ok, ...(error ? { error } : {}) });
        if (error) out.push({ type: "problem", kind: classifyError(error), message: error });
        out.push({ type: "status", state: "ready" });
        break;
      }
    }
    return out;
  }
}

export interface SessionOptions {
  workDir: string;
  mcpConfig: string;
  systemPrompt: string;
  model?: string;
  emit: (event: ChatEvent) => void;
  /** Claude Code hat seine Sitzungs-ID genannt (zum späteren Fortsetzen). */
  onSession?: (sessionId: string) => void;
  /**
   * Die alte Sitzung ließ sich nicht fortsetzen. Rückgabe: Text, der der nächsten Nachricht
   * vorangestellt wird, damit Claude trotzdem weiß, worum es ging.
   */
  onResumeFailed?: (resending: boolean) => string;
}

/** Ein laufendes Gespräch mit Claude Code. Startet bei Bedarf neu. */
export class ClaudeSession {
  readonly #o: SessionOptions;
  #proc: ChildProcessWithoutNullStreams | null = null;
  #parser = new StreamParser();
  #busy = false;
  #stderr = "";
  #stopping = false;
  #resume: string | undefined;
  /** Die letzte Nachricht, falls sie nach einem gescheiterten Fortsetzen noch einmal raus muss. */
  #lastSent: string | null = null;
  /** Wird der nächsten Nachricht vorangestellt (nach einem gescheiterten Fortsetzen). */
  #preface = "";

  constructor(options: SessionOptions) {
    this.#o = options;
  }

  get running(): boolean {
    return this.#proc !== null;
  }

  /** Welche Sitzung beim nächsten Start fortgesetzt wird (undefined: ein neues Gespräch). */
  setResume(sessionId: string | undefined): void {
    this.#resume = sessionId || undefined;
    this.#preface = "";
  }

  start(): boolean {
    if (this.#proc) return true;
    const launch = findClaude();
    if (!launch) {
      this.#o.emit({ type: "status", state: "offline" });
      this.#o.emit({ type: "problem", kind: "missing", message: "Claude Code ist auf diesem Rechner nicht zu finden." });
      return false;
    }
    this.#parser = new StreamParser();
    this.#stderr = "";
    this.#stopping = false;
    this.#o.emit({ type: "status", state: "starting" });
    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = spawn(launch.command, [...launch.args, ...claudeArgs(this.#o, this.#o.model, this.#resume)], {
        cwd: this.#o.workDir,
        env: { ...process.env, ...launch.env, CLAUDE_CODE_ENTRYPOINT: "lernbegleiter-desktop" },
        windowsHide: true,
      });
    } catch (error) {
      this.#o.emit({ type: "problem", kind: "missing", message: `Claude Code ließ sich nicht starten: ${String(error)}` });
      return false;
    }
    this.#proc = proc;
    // Claude Code meldet sich erst nach der ersten Nachricht. Läuft der Prozess, ist es bereit.
    proc.once("spawn", () => {
      if (this.#proc === proc && !this.#busy) this.#o.emit({ type: "status", state: "ready" });
    });
    let buffer = "";
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        const before = this.#parser.sessionId;
        const events = this.#parser.line(line);
        if (this.#parser.sessionId && this.#parser.sessionId !== before) {
          this.#resume = this.#parser.sessionId;
          this.#o.onSession?.(this.#parser.sessionId);
        }
        for (const e of events) {
          if (e.type === "turn-end") {
            this.#busy = false;
            this.#lastSent = null;
          }
          if (e.type === "status" && e.state === "ready" && this.#busy) continue;
          this.#o.emit(e);
        }
      }
    });
    // Schreiben in einen Prozess, der gerade endet, darf die App nicht stören; das Ende meldet "close".
    proc.stdin.on("error", () => {});
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk: string) => {
      this.#stderr = (this.#stderr + chunk).slice(-4000);
    });
    let failedToStart = false;
    proc.on("error", (error: NodeJS.ErrnoException) => {
      failedToStart = true;
      this.#o.emit({ type: "status", state: "offline" });
      this.#o.emit({ type: "problem", kind: error.code === "ENOENT" ? "missing" : "crashed", message: `Claude Code ließ sich nicht starten: ${error.message}` });
    });
    proc.on("close", (code) => {
      if (this.#proc !== proc) return;
      this.#proc = null;
      const wasBusy = this.#busy;
      this.#busy = false;
      // Konnte gar nicht starten: das wurde schon gemeldet.
      if (this.#stopping || failedToStart) return;
      const why = this.#stderr.trim().split("\n").slice(-3).join(" ").slice(0, 500);
      if (this.#resume && isMissingSession(why)) {
        // Das alte Gespräch kennt Claude Code nicht mehr: neu beginnen, mit dem Verlauf als Erinnerung.
        this.#resume = undefined;
        const pending = wasBusy ? this.#lastSent : null;
        this.#preface = this.#o.onResumeFailed?.(pending !== null) ?? "";
        if (pending !== null) this.send(pending);
        else this.start();
        return;
      }
      this.#o.emit({ type: "status", state: "offline" });
      if (wasBusy) this.#o.emit({ type: "turn-end", ok: false, error: why || `Claude Code wurde beendet (${code}).` });
      this.#o.emit({ type: "problem", kind: why ? classifyError(why) === "other" ? "crashed" : classifyError(why) : "crashed", message: why || `Claude Code wurde unerwartet beendet (${code}).` });
    });
    return true;
  }

  /** Schickt eine Nachricht des Nutzers. Startet Claude, falls nötig. */
  send(text: string): boolean {
    if (!this.start() || !this.#proc) return false;
    this.#busy = true;
    this.#lastSent = text;
    this.#o.emit({ type: "status", state: "busy" });
    const full = this.#preface + text;
    this.#preface = "";
    const message = { type: "user", message: { role: "user", content: [{ type: "text", text: full }] } };
    this.#proc.stdin.write(`${JSON.stringify(message)}\n`);
    return true;
  }

  stop(): void {
    const proc = this.#proc;
    if (!proc) return;
    this.#stopping = true;
    this.#proc = null;
    this.#busy = false;
    proc.stdin.end();
    // Freundlich beenden, notfalls hart.
    setTimeout(() => {
      if (proc.exitCode === null) proc.kill();
    }, 1500).unref();
  }

  restart(): void {
    this.stop();
    this.start();
  }
}

