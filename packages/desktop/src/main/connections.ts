/**
 * Einstellungen > Verbindungen: Wo ist Claude Code, ist es angemeldet, welche Verbindung ist aktiv?
 * Hier wird auch installiert, angemeldet und der PATH ergänzt. Der Chat (ClaudeSession) fragt nur
 * `resolve()`: womit soll Claude Code gestartet werden, oder warum geht es gerade nicht.
 *
 * Grundsätze:
 * - Die App liest und speichert keine Anmeldedaten von Claude Code. Die Anmeldung läuft komplett
 *   über `claude auth login`, geprüft wird nur der Exit-Code von `claude auth status`.
 * - Kein stiller Wechsel zum API-Schlüssel: Die aktive Verbindung ändert nur der Nutzer.
 * - Mit dem Abo geht ein ANTHROPIC_API_KEY aus der Umgebung nicht an Claude Code weiter, sonst würde
 *   Claude Code ihn stillschweigend statt des Abos benutzen.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ActionResult, ConnectionEvent, ConnectionInfo, ConnectionMode, ProblemKind, TaskInfo } from "../shared.js";
import {
  appendToPath,
  cleanOutput,
  defaultDeps,
  explainInstallFailure,
  installMethods,
  isInTerminalPath,
  locateClaude,
  shellProfile,
  shellProfileLine,
  spawnSpec,
  UnsafeArgumentError,
  verifyClaude,
  type ClaudeInstall,
  type Launch,
  type LocateDeps,
} from "./locate.js";
import { isApiKey, keyHint, maskKey, SecretBox, SettingsStore } from "./settings.js";

export type Resolved = { ok: true; launch: Launch; env: NodeJS.ProcessEnv } | { ok: false; kind: ProblemKind; message: string };

export interface ConnectionsOptions {
  settings: SettingsStore;
  secrets: SecretBox;
  emit: (event: ConnectionEvent) => void;
  /** Nur diesen Pfad prüfen, nicht suchen (Tests: LERNBEGLEITER_CLAUDE). */
  override?: string | undefined;
  deps?: LocateDeps;
}

const AUTH_VARS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];
const MAX_OUTPUT = 30_000;

export class Connections {
  readonly #o: ConnectionsOptions;
  readonly #d: LocateDeps;
  #found: ClaudeInstall | null = null;
  #claude: ConnectionInfo["claude"] = { state: "searching" };
  #task: TaskInfo | null = null;
  #proc: ChildProcess | null = null;
  #cancelled = false;
  #scan: Promise<void> | null = null;
  #scanned: Promise<void>;
  #markScanned!: () => void;

  constructor(o: ConnectionsOptions) {
    this.#o = o;
    this.#d = o.deps ?? defaultDeps();
    this.#scanned = new Promise((r) => (this.#markScanned = r));
  }

  /** Erfüllt, sobald die erste Suche durch ist. */
  whenScanned(): Promise<void> {
    return this.#scanned;
  }

  get mode(): ConnectionMode {
    return this.#o.settings.get().mode === "api-key" ? "api-key" : "claude-code";
  }

  #apiKey(): string | null {
    const sealed = this.#o.settings.get().apiKey;
    return sealed ? this.#o.secrets.open(sealed) : null;
  }

  info(): ConnectionInfo {
    const s = this.#o.settings.get();
    const key = s.apiKey ? this.#apiKey() : null;
    const found = this.#found !== null;
    const ready = this.mode === "api-key" ? found && key !== null : this.#claude.state === "ready";
    return {
      mode: this.mode,
      platform: this.#d.platform,
      ready,
      claude: { ...this.#claude },
      apiKey: { stored: !!s.apiKey, readable: key !== null, ...(s.apiKey && s.apiKeyHint ? { masked: maskKey(s.apiKeyHint) } : {}) },
      installMethods: installMethods(this.#d.platform).map(({ id, label, shown }) => ({ id, label, shown })),
      task: this.#task ? { ...this.#task } : null,
    };
  }

  /** Was sich an der Verbindung für den Chat ändert. Ändert es sich, startet der Chat Claude neu. */
  signature(): string {
    const i = this.info();
    return JSON.stringify([i.ready, i.mode, this.#found?.path, i.claude.loggedIn, this.#o.settings.get().apiKey ?? ""]);
  }

  #publish(): void {
    this.#o.emit({ type: "info", info: this.info() });
  }

  /** Umgebung für Claude Code, je nach Verbindung. */
  #env(mode = this.mode): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const v of AUTH_VARS) for (const k of Object.keys(env)) if (k.toUpperCase() === v) delete env[k];
    if (mode === "api-key") {
      const key = this.#apiKey();
      if (key) env.ANTHROPIC_API_KEY = key;
    }
    return env;
  }

  /** Womit der Chat Claude Code startet, oder warum es gerade nicht geht. */
  resolve(): Resolved {
    if (!this.#found) {
      if (this.#claude.state === "searching") return { ok: false, kind: "missing", message: "Claude Code wird noch gesucht." };
      return { ok: false, kind: "missing", message: "Claude Code ist auf diesem Rechner nicht zu finden." };
    }
    if (this.mode === "api-key") {
      if (!this.#apiKey())
        return { ok: false, kind: "apikey", message: this.#o.settings.get().apiKey ? "Der gespeicherte API-Schlüssel lässt sich hier nicht lesen." : "Es ist kein API-Schlüssel gespeichert." };
    } else if (this.#claude.loggedIn === false) {
      return { ok: false, kind: "login", message: "Claude Code ist nicht angemeldet." };
    }
    return { ok: true, launch: this.#found.launch, env: this.#env() };
  }

  /** Sucht Claude Code und prüft die Anmeldung. Gleichzeitige Aufrufe teilen sich eine Suche. */
  refresh(): Promise<void> {
    if (this.#scan) return this.#scan;
    this.#claude = { state: "searching" };
    this.#publish();
    this.#scan = this.#doRefresh()
      .catch((error: unknown) => {
        this.#found = null;
        this.#claude = { state: "error", message: `Die Suche ist fehlgeschlagen: ${String(error)}` };
      })
      .finally(() => {
        this.#scan = null;
        this.#markScanned();
        this.#publish();
      });
    return this.#scan;
  }

  async #doRefresh(): Promise<void> {
    const saved = this.#o.settings.get().claudePath;
    const r = await locateClaude({ savedPath: saved, override: this.#o.override }, this.#d);
    this.#found = r.found;
    const failed = r.savedPathFailed ? { savedPathFailed: r.savedPathFailed } : {};
    if (!r.found) {
      this.#claude = { state: "missing", ...failed };
      return;
    }
    // Den vollen Pfad merken: Ab jetzt startet die App Claude Code nur noch darüber.
    if (r.found.via !== "override" && r.found.path !== saved) this.#o.settings.update({ claudePath: r.found.path });
    const [loggedIn, inTerminalPath] = await Promise.all([this.#checkLogin(r.found), r.found.via === "override" ? Promise.resolve(null) : isInTerminalPath(r.found.path, this.#d).catch(() => null)]);
    const base = { path: r.found.path, version: r.found.version, via: r.found.via, inTerminalPath, loggedIn: loggedIn.loggedIn, ...failed };
    if (loggedIn.error) this.#claude = { state: "error", ...base, message: loggedIn.error };
    else this.#claude = { state: loggedIn.loggedIn === false ? "logged-out" : "ready", ...base };
  }

  /** `claude auth status`: Exit-Code 0 = angemeldet, 1 = nicht. Die Ausgabe selbst wird nicht ausgewertet oder gespeichert. */
  async #checkLogin(found: ClaudeInstall): Promise<{ loggedIn: boolean | null; error?: string }> {
    const r = await this.#d.run({ ...found.launch, baseEnv: this.#env("claude-code") }, ["auth", "status"], 20_000);
    if (r.code === 0) return { loggedIn: true };
    // Ältere Versionen kennen "auth" nicht: dann weiß es erst der Chat.
    if (/unknown (command|option)|unrecognized|did you mean|invalid command/i.test(r.stderr + r.stdout)) return { loggedIn: null };
    if (r.code === 1) return { loggedIn: false };
    return { loggedIn: null, error: `Claude Code antwortet nicht auf „auth status“${r.error ? ` (${r.error})` : ""}.` };
  }

  // ------------------------------------------------------------ Pfad von Hand

  async setClaudePath(input: unknown): Promise<ActionResult> {
    const file = typeof input === "string" ? input.trim().replace(/^"(.*)"$/, "$1") : "";
    const P = this.#d.platform === "win32" ? path.win32 : path.posix;
    if (!file || file.length > 1000 || !P.isAbsolute(file)) return this.#result(false, "Bitte gib den vollständigen Pfad an, zum Beispiel " + (this.#d.platform === "win32" ? "C:\\Users\\du\\.local\\bin\\claude.exe" : "/home/du/.local/bin/claude") + ".");
    const r = await verifyClaude(file, "settings", this.#d);
    if ("reason" in r) return this.#result(false, `Unter diesem Pfad läuft kein Claude Code (${r.reason}).`);
    this.#o.settings.update({ claudePath: file });
    await this.refresh();
    return this.#result(true, `Claude Code ${r.version} wird ab jetzt von hier gestartet.`);
  }

  // ------------------------------------------------------------ API-Schlüssel und Verbindungswahl

  saveApiKey(input: unknown): ActionResult {
    const key = typeof input === "string" ? input.trim() : "";
    if (!isApiKey(key)) return this.#result(false, "Das sieht nicht wie ein Anthropic-API-Schlüssel aus (er beginnt mit sk-ant-).");
    this.#o.settings.update({ apiKey: this.#o.secrets.seal(key), apiKeyHint: keyHint(key) });
    this.#publish();
    return this.#result(true, this.mode === "api-key" ? "Gespeichert." : "Gespeichert. Aktiv wird er erst, wenn du ihn oben als Verbindung wählst.");
  }

  deleteApiKey(): ActionResult {
    const wasActive = this.mode === "api-key";
    // Ohne Schlüssel geht nur noch das Abo; das kostet nichts extra.
    this.#o.settings.update({ apiKey: undefined, apiKeyHint: undefined, ...(wasActive ? { mode: "claude-code" } : {}) });
    this.#publish();
    return this.#result(true, wasActive ? "Gelöscht. Aktiv ist jetzt wieder dein Claude-Abo." : "Gelöscht.");
  }

  setMode(input: unknown): ActionResult {
    if (input !== "claude-code" && input !== "api-key") return this.#result(false, "Unbekannte Verbindung.");
    if (input === "api-key" && !this.#apiKey()) return this.#result(false, "Speichere zuerst einen API-Schlüssel.");
    this.#o.settings.update({ mode: input });
    this.#publish();
    return this.#result(true);
  }

  // ------------------------------------------------------------ PATH ergänzen

  async addToPath(): Promise<ActionResult> {
    const file = this.#found?.path;
    if (!file) return this.#result(false, "Claude Code ist noch nicht gefunden.");
    const P = this.#d.platform === "win32" ? path.win32 : path.posix;
    const dir = P.dirname(file);
    try {
      if (this.#d.platform === "win32") await this.#addToWindowsPath(dir);
      else this.#addToShellProfile(dir);
    } catch (error) {
      return this.#result(false, `Der PATH ließ sich nicht ändern: ${(error as Error).message}`);
    }
    await this.refresh();
    return this.#result(true, "Erledigt. Neue Terminalfenster finden claude jetzt; schon offene Fenster noch nicht.");
  }

  /** Nur der Benutzer-PATH, als REG_EXPAND_SZ, angehängt statt überschrieben. Kein setx (schneidet lange Werte ab). */
  async #addToWindowsPath(dir: string): Promise<void> {
    const ps = (script: string, env: NodeJS.ProcessEnv = {}) =>
      this.#d.run({ command: "powershell.exe", args: [], env }, ["-NoProfile", "-NonInteractive", "-Command", script], 20_000);
    const read = await ps(
      "$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment'); if ($k) { [Console]::Out.Write($k.GetValue('Path','',[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)) }",
    );
    if (read.code !== 0) throw new Error(read.error ?? read.stderr.trim() ?? "PowerShell");
    const next = appendToPath(read.stdout.replace(/\r?\n$/, ""), dir, "win32", this.#d.env);
    if (next === null) return;
    // Der neue Wert geht über eine Umgebungsvariable hinein, nie in den Befehl selbst.
    const write = await ps(
      "$k=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment'); $k.SetValue('Path',$env:LERNBEGLEITER_NEUER_PATH,[Microsoft.Win32.RegistryValueKind]::ExpandString); $k.Close(); " +
        // Damit Explorer und neue Terminals es mitbekommen (WM_SETTINGCHANGE):
        "[Environment]::SetEnvironmentVariable('LERNBEGLEITER_PATH_SIGNAL','1','User'); [Environment]::SetEnvironmentVariable('LERNBEGLEITER_PATH_SIGNAL',$null,'User')",
      { LERNBEGLEITER_NEUER_PATH: next },
    );
    if (write.code !== 0) throw new Error(write.error ?? write.stderr.trim() ?? "PowerShell");
  }

  #addToShellProfile(dir: string): void {
    const file = shellProfile(this.#d.env, this.#d.home, this.#d.platform);
    const line = shellProfileLine(dir);
    let current = "";
    try {
      current = readFileSync(file, "utf8");
    } catch {
      // Gibt es noch nicht: wird angelegt.
    }
    if (current.split(/\r?\n/).some((l) => l.trim() === line)) return;
    appendFileSync(file, `${current && !current.endsWith("\n") ? "\n" : ""}\n# Claude Code (eingetragen vom Lernbegleiter)\n${line}\n`);
  }

  // ------------------------------------------------------------ Installieren und Anmelden (mit Live-Ausgabe)

  #startTask(kind: TaskInfo["kind"], command: string, args: string[], env: NodeJS.ProcessEnv, verbatim: boolean, onExit: (code: number | null, spawnError?: string) => Promise<{ ok: boolean; message: string }>): ActionResult {
    if (this.#task?.running) return this.#result(false, "Es läuft schon etwas. Warte, bis es fertig ist, oder brich es ab.");
    const task: TaskInfo = { kind, running: true, output: "" };
    this.#cancelled = false;
    this.#task = task;
    const add = (raw: string) => {
      const text = cleanOutput(raw);
      if (!text) return;
      task.output = (task.output + text).slice(-MAX_OUTPUT);
      this.#o.emit({ type: "output", kind, text });
    };
    let spawnError: string | undefined;
    let finished = false;
    const finish = (code: number | null) => {
      if (finished) return;
      finished = true;
      this.#proc = null;
      void onExit(code, spawnError ?? (this.#cancelled ? "abgebrochen" : undefined)).then(({ ok, message }) => {
        Object.assign(task, { running: false, ok, message });
        this.#publish();
      });
    };
    try {
      const proc = spawn(command, args, { env, windowsHide: true, windowsVerbatimArguments: verbatim, stdio: ["pipe", "pipe", "pipe"] });
      this.#proc = proc;
      proc.stdout?.setEncoding("utf8").on("data", add);
      proc.stderr?.setEncoding("utf8").on("data", add);
      proc.stdin?.on("error", () => {});
      proc.on("error", (error) => {
        spawnError = error.message;
        add(`\n${error.message}\n`);
        finish(null);
      });
      proc.on("close", (code) => finish(code));
    } catch (error) {
      spawnError = (error as Error).message;
      finish(null);
    }
    this.#publish();
    return this.#result(true);
  }

  install(methodId: unknown): ActionResult {
    const method = installMethods(this.#d.platform).find((m) => m.id === methodId);
    if (!method) return this.#result(false, "Unbekannte Installationsmethode.");
    return this.#startTask("install", method.command, method.args, { ...process.env }, false, async (code, spawnError) => {
      const output = this.#task?.output ?? "";
      // Danach neu suchen: ohne Neustart der App (der PATH dieses Prozesses ist veraltet, die Suche weiß das).
      await this.refresh();
      if (this.#found && code === 0) return { ok: true, message: `Claude Code ${this.#found.version} ist installiert.${this.#claude.state === "logged-out" ? " Melde dich jetzt noch an." : ""}` };
      if (this.#found) return { ok: true, message: `Claude Code ${this.#found.version} ist da, auch wenn die Installation einen Fehler meldete.` };
      return { ok: false, message: explainInstallFailure(output, code, spawnError) };
    });
  }

  login(): ActionResult {
    if (!this.#found) return this.#result(false, "Claude Code ist noch nicht gefunden.");
    let spec: ReturnType<typeof spawnSpec>;
    try {
      spec = spawnSpec(this.#found.launch, ["auth", "login"], this.#d.platform);
    } catch (error) {
      return this.#result(false, error instanceof UnsafeArgumentError ? error.message : String(error));
    }
    return this.#startTask("login", spec.command, spec.args, { ...this.#env("claude-code"), ...this.#found.launch.env }, spec.verbatim, async (code, spawnError) => {
      await this.refresh();
      if (this.#claude.loggedIn) return { ok: true, message: "Angemeldet. Claude ist bereit." };
      return { ok: false, message: spawnError ? `Die Anmeldung ließ sich nicht starten: ${spawnError}` : `Die Anmeldung ist nicht abgeschlossen${code !== null ? ` (Code ${code})` : ""}. Versuch es noch einmal.` };
    });
  }

  /** Eine Zeile an die laufende Anmeldung, falls Claude Code nach einem Code fragt. Wird nirgends gespeichert. */
  taskInput(text: unknown): void {
    if (typeof text !== "string" || !this.#proc?.stdin || this.#task?.kind !== "login") return;
    this.#proc.stdin.write(`${text.replace(/[\r\n]/g, "").slice(0, 2000)}\n`);
  }

  cancelTask(): void {
    const proc = this.#proc;
    if (!proc) return;
    this.#cancelled = true;
    proc.stdin?.end();
    proc.kill();
    if (this.#task) this.#task.output += "\n[abgebrochen]\n";
  }

  #result(ok: boolean, message?: string): ActionResult {
    return { ok, ...(message ? { message } : {}), info: this.info() };
  }

  close(): void {
    this.#proc?.kill();
  }
}
