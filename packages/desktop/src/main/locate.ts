/**
 * Claude Code finden, prüfen und sicher starten. Alles, was die App über Claude Code wissen muss,
 * steht hier, damit es überall gleich läuft: Chat, Versionsprüfung, Anmeldung.
 *
 * Gesucht wird in dieser Reihenfolge, genommen wird der erste Treffer, bei dem `claude --version`
 * klappt:
 *   a) der in den Einstellungen gespeicherte Pfad
 *   b) PATH (Windows: where.exe claude, sonst: which claude)
 *   c) Windows: PATH frisch aus der Registry (Benutzer + System), weil ein laufendes Programm
 *      Änderungen daran sonst nicht mitbekommt (zum Beispiel direkt nach einer Installation)
 *   d) die üblichen Orte der offiziellen Installationen
 *
 * Nichts davon geht durch eine Shell, außer ein npm-Starter (.cmd) lässt sich nicht anders starten.
 * Dann gehen nur Argumente durch, die nachweislich keine Sonderzeichen der Kommandozeile enthalten.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export type Platform = NodeJS.Platform;

/** Wie ein Programm gestartet wird. `cmdFile`: ein .cmd/.bat, das nur über cmd.exe startet. */
export interface Launch {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  cmdFile?: string;
  /** Statt process.env als Grundlage (um Variablen wegzulassen). */
  baseEnv?: NodeJS.ProcessEnv;
}

export type FoundVia = "settings" | "path" | "registry" | "known" | "override";

export interface ClaudeInstall {
  /** Voller Pfad der Datei, die gestartet wird. */
  path: string;
  version: string;
  via: FoundVia;
  launch: Launch;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Konnte gar nicht starten (zum Beispiel: Datei fehlt). */
  error?: string;
}

export interface LocateDeps {
  platform: Platform;
  env: NodeJS.ProcessEnv;
  home: string;
  exists: (p: string) => boolean;
  readText: (p: string) => string | null;
  /** Startet ein Programm ohne Shell und sammelt die Ausgabe. */
  run: (launch: Launch, args: string[], timeoutMs: number) => Promise<RunResult>;
}

export interface LocateResult {
  found: ClaudeInstall | null;
  /** Der gespeicherte Pfad gibt es nicht mehr oder er funktioniert nicht. */
  savedPathFailed?: string;
  /** Kandidaten, die es gab, die aber `--version` nicht bestanden haben (für die Fehlersuche). */
  rejected: { path: string; reason: string }[];
}

const pathFor = (platform: Platform) => (platform === "win32" ? path.win32 : path.posix);
const isWin = (p: Platform) => p === "win32";

// ---------------------------------------------------------------- Start ohne Shell

/** Zeichen, die cmd.exe in einer Befehlszeile auswertet. Was eines davon enthält, geht nie an cmd.exe. */
const CMD_UNSAFE = /["%!^&|<>()\r\n\0]/;

export class UnsafeArgumentError extends Error {}

/** Die Befehlszeile für cmd.exe /d /s /c, nur aus geprüften Teilen. Wirft, wenn ein Teil nicht sicher ist. */
export function cmdLine(file: string, args: string[]): string {
  for (const part of [file, ...args]) {
    if (CMD_UNSAFE.test(part)) throw new UnsafeArgumentError(`Dieses Argument lässt sich über cmd.exe nicht sicher übergeben: ${part.slice(0, 80)}`);
  }
  // /s: cmd.exe nimmt das äußerste Paar Anführungszeichen weg, der Rest bleibt wörtlich.
  return `"${[file, ...args].map((a) => `"${a}"`).join(" ")}"`;
}

/** Programm und Argumente, so wie sie an spawn gehen. */
export function spawnSpec(launch: Launch, args: string[], platform: Platform = process.platform, env: NodeJS.ProcessEnv = process.env): { command: string; args: string[]; verbatim: boolean } {
  if (launch.cmdFile) {
    if (!isWin(platform)) throw new Error("cmd.exe gibt es nur unter Windows.");
    return { command: env.ComSpec ?? env.COMSPEC ?? "cmd.exe", args: ["/d", "/s", "/c", cmdLine(launch.cmdFile, [...launch.args, ...args])], verbatim: true };
  }
  return { command: launch.command, args: [...launch.args, ...args], verbatim: false };
}

/** Startet ein Programm ohne Shell, sammelt Ausgabe, bricht nach `timeoutMs` ab. */
export function runCapture(launch: Launch, args: string[], timeoutMs: number, extraEnv: NodeJS.ProcessEnv = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    let spec: ReturnType<typeof spawnSpec>;
    try {
      spec = spawnSpec(launch, args);
    } catch (error) {
      return resolve({ code: null, stdout: "", stderr: "", error: (error as Error).message });
    }
    let stdout = "";
    let stderr = "";
    let done = false;
    const finish = (r: RunResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(spec.command, spec.args, {
        env: { ...(launch.baseEnv ?? process.env), ...launch.env, ...extraEnv },
        windowsHide: true,
        windowsVerbatimArguments: spec.verbatim,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      return resolve({ code: null, stdout: "", stderr: "", error: (error as Error).message });
    }
    const timer = setTimeout(() => {
      child.kill();
      finish({ code: null, stdout, stderr, error: `keine Antwort nach ${Math.round(timeoutMs / 1000)} s` });
    }, timeoutMs);
    child.stdout?.setEncoding("utf8").on("data", (c: string) => (stdout = (stdout + c).slice(-20_000)));
    child.stderr?.setEncoding("utf8").on("data", (c: string) => (stderr = (stderr + c).slice(-20_000)));
    child.on("error", (error) => finish({ code: null, stdout, stderr, error: error.message }));
    child.on("close", (code) => finish({ code, stdout, stderr }));
  });
}

// ---------------------------------------------------------------- Wie wird eine Datei gestartet?

/** Node mit einem Skript: in Electron über ELECTRON_RUN_AS_NODE, in der Web-Version ist es ohnehin Node. */
const asNode = (script: string): Launch => ({ command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: "1" } });

/**
 * Wie eine gefundene Datei gestartet wird. Ein npm-Starter (claude.cmd) startet unter Windows nicht
 * wie eine .exe; lieber direkt das Skript oder Programm dahinter, nur notfalls über cmd.exe.
 */
export function launchFor(file: string, d: Pick<LocateDeps, "platform" | "exists" | "readText">): Launch {
  const P = pathFor(d.platform);
  if (/\.(c|m)?js$/i.test(file)) return asNode(file);
  if (isWin(d.platform) && /\.(cmd|bat)$/i.test(file)) {
    const dir = P.dirname(file);
    const cli = P.join(dir, "node_modules", "@anthropic-ai", "claude-code", "cli.js");
    if (d.exists(cli)) return asNode(cli);
    // Andere Starter nennen ihr Ziel relativ zu sich selbst: "%dp0%\...\claude.exe" oder "%~dp0\...\cli.js".
    const text = d.readText(file) ?? "";
    for (const m of text.matchAll(/"%~?dp0%?\\([^"%]+?\.(?:exe|js|mjs|cjs))"/gi)) {
      const target = P.join(dir, m[1]!);
      if (d.exists(target)) return /\.exe$/i.test(target) ? { command: target, args: [], env: {} } : asNode(target);
    }
    return { command: file, args: [], env: {}, cmdFile: file };
  }
  return { command: file, args: [], env: {} };
}

// ---------------------------------------------------------------- Wo suchen?

/** Teilt einen PATH-Wert, ersetzt %VARIABLEN% (Windows) und wirft Leeres weg. */
export function splitPath(value: string, platform: Platform, env: NodeJS.ProcessEnv = {}): string[] {
  const sep = isWin(platform) ? ";" : ":";
  return value
    .split(sep)
    .map((p) => p.trim().replace(/^"(.*)"$/, "$1"))
    .map((p) => (isWin(platform) ? p.replace(/%([^%]+)%/g, (all, name: string) => envGet(env, name) ?? all) : p))
    .filter(Boolean);
}

/** Umgebungsvariable ohne Rücksicht auf Groß- und Kleinschreibung (unter Windows heißt PATH oft "Path"). */
export function envGet(env: NodeJS.ProcessEnv, name: string): string | undefined {
  if (env[name] !== undefined) return env[name];
  const key = Object.keys(env).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? env[key] : undefined;
}

/** Liest den Wert von `reg query ... /v Path`. */
export function parseRegQuery(output: string): string | null {
  const m = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im.exec(output);
  return m ? m[1]!.trim() : null;
}

export const REG_USER = "HKCU\\Environment";
export const REG_SYSTEM = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment";

/** Die üblichen Orte der offiziellen Installationen. */
export function knownLocations(platform: Platform, env: NodeJS.ProcessEnv, home: string): string[] {
  const P = pathFor(platform);
  if (isWin(platform)) {
    const profile = envGet(env, "USERPROFILE") ?? home;
    const local = envGet(env, "LOCALAPPDATA") ?? P.join(profile, "AppData", "Local");
    const roaming = envGet(env, "APPDATA") ?? P.join(profile, "AppData", "Roaming");
    return [P.join(profile, ".local", "bin", "claude.exe"), P.join(local, "Microsoft", "WinGet", "Links", "claude.exe"), P.join(roaming, "npm", "claude.cmd")];
  }
  return [P.join(home, ".local", "bin", "claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude"];
}

/** Sucht in den Ordnern eines PATH nach claude, so wie die Kommandozeile es täte. */
export function inDirs(dirs: string[], d: Pick<LocateDeps, "platform" | "exists" | "env">): string[] {
  const P = pathFor(d.platform);
  const names = isWin(d.platform)
    ? (envGet(d.env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD")
        .split(";")
        .map((e) => e.trim().toLowerCase())
        .filter((e) => [".com", ".exe", ".bat", ".cmd"].includes(e))
        .map((e) => `claude${e}`)
    : ["claude"];
  const out: string[] = [];
  for (const dir of dirs) for (const n of names) if (d.exists(P.join(dir, n))) out.push(P.join(dir, n));
  return out;
}

/** Was `where.exe`/`which` ausgibt, als Liste; unter Windows nur, was sich starten lässt. */
export function parseWhich(output: string, platform: Platform): string[] {
  return output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && (!isWin(platform) || /\.(exe|cmd|bat|com)$/i.test(l)));
}

/** Die Versionsnummer aus `claude --version` ("2.0.31 (Claude Code)"). */
export function parseVersion(stdout: string): string | null {
  const m = /\d+\.\d+\.\d+[\w.-]*/.exec(stdout);
  return m ? m[0] : null;
}

// ---------------------------------------------------------------- Suche

export interface LocateOptions {
  savedPath?: string | undefined;
  /** Nur dieser Kandidat (Tests: LERNBEGLEITER_CLAUDE). */
  override?: string | undefined;
}

/** Sucht Claude Code (Reihenfolge oben). Jeder Kandidat muss `--version` bestehen. */
export async function locateClaude(o: LocateOptions, d: LocateDeps = defaultDeps()): Promise<LocateResult> {
  const rejected: LocateResult["rejected"] = [];
  const tried = new Set<string>();
  const key = (p: string) => (isWin(d.platform) ? p.toLowerCase() : p);

  async function check(file: string, via: FoundVia): Promise<ClaudeInstall | null> {
    if (tried.has(key(file))) return null;
    tried.add(key(file));
    const r = await verifyClaude(file, via, d);
    if ("reason" in r) {
      rejected.push({ path: file, reason: r.reason });
      return null;
    }
    return r;
  }

  if (o.override) return { found: await check(o.override, "override"), rejected };

  let savedPathFailed: string | undefined;
  if (o.savedPath) {
    const hit = await check(o.savedPath, "settings");
    if (hit) return { found: hit, rejected };
    savedPathFailed = o.savedPath;
  }
  const result = (found: ClaudeInstall | null): LocateResult => ({ found, rejected, ...(savedPathFailed ? { savedPathFailed } : {}) });

  // b) PATH, so wie die Kommandozeile ihn sieht
  const which = isWin(d.platform)
    ? await d.run({ command: "where.exe", args: [], env: {} }, ["claude"], 10_000)
    : await d.run({ command: "which", args: [], env: {} }, ["-a", "claude"], 10_000);
  const viaWhich = which.code === 0 ? parseWhich(which.stdout, d.platform) : [];
  // Kein where/which (selten): selbst im PATH dieses Prozesses nachsehen.
  const candidates = viaWhich.length || which.code === 0 || which.code === 1 ? viaWhich : inDirs(splitPath(envGet(d.env, "PATH") ?? "", d.platform, d.env), d);
  for (const file of candidates) {
    const hit = await check(file, "path");
    if (hit) return result(hit);
  }

  // c) PATH frisch aus der Registry
  if (isWin(d.platform)) {
    for (const file of inDirs(await registryPath(d), d)) {
      const hit = await check(file, "registry");
      if (hit) return result(hit);
    }
  }

  // d) bekannte Orte
  for (const file of knownLocations(d.platform, d.env, d.home)) {
    const hit = await check(file, "known");
    if (hit) return result(hit);
  }
  return result(null);
}

/** Prüft eine Datei: gibt es sie, und meldet sie sich bei `--version` mit einer Versionsnummer? */
export async function verifyClaude(file: string, via: FoundVia, d: LocateDeps = defaultDeps()): Promise<ClaudeInstall | { reason: string }> {
  if (!d.exists(file)) return { reason: "nicht vorhanden" };
  const launch = launchFor(file, d);
  const r = await d.run(launch, ["--version"], 15_000);
  const version = r.code === 0 ? parseVersion(r.stdout) : null;
  if (!version) return { reason: r.error ?? (r.stderr.trim().split("\n").pop() || `antwortet nicht wie Claude Code (Code ${r.code})`) };
  return { path: file, version, via, launch };
}

/** PATH-Ordner aus der Registry, erst Benutzer, dann System (wie Windows sie zusammensetzt: System zuerst). */
export async function registryPath(d: Pick<LocateDeps, "run" | "platform" | "env">): Promise<string[]> {
  if (!isWin(d.platform)) return [];
  const reg = { command: "reg.exe", args: [], env: {} };
  const [system, user] = await Promise.all([REG_SYSTEM, REG_USER].map((k) => d.run(reg, ["query", k, "/v", "Path"], 10_000)));
  return [system, user].flatMap((r) => (r && r.code === 0 ? splitPath(parseRegQuery(r.stdout) ?? "", d.platform, d.env) : []));
}

/** Steht der Ordner im PATH, den ein neues Terminal bekäme? */
export async function isInTerminalPath(file: string, d: LocateDeps): Promise<boolean> {
  const P = pathFor(d.platform);
  const dir = P.dirname(file);
  if (isWin(d.platform)) return containsDir(await registryPath(d), dir, d.platform);
  if (containsDir(splitPath(envGet(d.env, "PATH") ?? "", d.platform), dir, d.platform)) return true;
  // Aus dem Dock gestartet hat die App einen knappen PATH: die Login-Shell fragen.
  const shell = envGet(d.env, "SHELL") || "/bin/sh";
  const r = await d.run({ command: shell, args: [], env: {} }, ["-lc", "command -v claude"], 5000);
  return r.code === 0 && r.stdout.trim() !== "";
}

const norm = (p: string, platform: Platform) => {
  const n = pathFor(platform).normalize(p).replace(/[\\/]+$/, "");
  return isWin(platform) ? n.toLowerCase() : n;
};

export function containsDir(dirs: string[], dir: string, platform: Platform): boolean {
  const want = norm(dir, platform);
  return dirs.some((d) => norm(d, platform) === want);
}

/** Hängt einen Ordner an einen PATH-Wert an. Nichts wird überschrieben, nichts doppelt. `null`: steht schon drin. */
export function appendToPath(current: string, dir: string, platform: Platform, env: NodeJS.ProcessEnv = {}): string | null {
  if (containsDir(splitPath(current, platform, env), dir, platform)) return null;
  const sep = isWin(platform) ? ";" : ":";
  const trimmed = current.replace(new RegExp(`\\${sep}+$`), "");
  return trimmed ? `${trimmed}${sep}${dir}` : dir;
}

/** Was in die Startdatei der Shell kommt (macOS/Linux). */
export function shellProfileLine(dir: string): string {
  return `export PATH="$PATH:${dir.replace(/(["\\$`])/g, "\\$1")}"`;
}

/** Welche Startdatei die Shell des Nutzers liest. */
export function shellProfile(env: NodeJS.ProcessEnv, home: string, platform: Platform): string {
  const shell = envGet(env, "SHELL") ?? "";
  if (/zsh$/.test(shell)) return path.posix.join(home, ".zshrc");
  if (/bash$/.test(shell)) return path.posix.join(home, platform === "darwin" ? ".bash_profile" : ".bashrc");
  return path.posix.join(home, ".profile");
}

// ---------------------------------------------------------------- Installieren

export interface InstallMethod {
  id: "script" | "winget";
  label: string;
  /** So steht der Befehl in der App, genau so läuft er. */
  shown: string;
  command: string;
  args: string[];
}

/** Nur offizielle Quellen. Die Befehle sind fest, es geht nichts vom Nutzer hinein. */
export function installMethods(platform: Platform): InstallMethod[] {
  if (isWin(platform)) {
    return [
      {
        id: "script",
        label: "Offizielles Installationsskript (empfohlen)",
        shown: "irm https://claude.ai/install.ps1 | iex",
        command: "powershell.exe",
        args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"],
      },
      {
        id: "winget",
        label: "Über winget",
        shown: "winget install Anthropic.ClaudeCode",
        command: "winget.exe",
        args: ["install", "Anthropic.ClaudeCode", "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity"],
      },
    ];
  }
  return [
    {
      id: "script",
      label: "Offizielles Installationsskript",
      shown: "curl -fsSL https://claude.ai/install.sh | bash",
      command: "bash",
      args: ["-c", "curl -fsSL https://claude.ai/install.sh | bash"],
    },
  ];
}

/** Übersetzt die Ausgabe einer gescheiterten Installation in einen verständlichen Satz. */
export function explainInstallFailure(output: string, code: number | null, spawnError?: string): string {
  const all = `${spawnError ?? ""}\n${output}`;
  if (/abgebrochen/.test(spawnError ?? "")) return "Die Installation wurde abgebrochen.";
  if (/ENOENT/.test(spawnError ?? "")) return "Das Programm für die Installation fehlt auf diesem Rechner. Versuch die andere Methode oder installiere Claude Code von Hand.";
  if (/could not resolve|resolve host|getaddrinfo|ENOTFOUND|name or service not known|remote name could not be resolved|Remotename|unable to connect|failed to connect|no internet|network is unreachable|timed out|Zeitüberschreitung|Verbindung/i.test(all))
    return "Keine Verbindung zu claude.ai. Bitte prüfe deine Internetverbindung und versuch es noch einmal.";
  if (/permission denied|access is denied|Zugriff verweigert|EACCES|unauthorized ?access/i.test(all)) return "Keine Schreibrechte im Zielordner. Die Installation braucht keine Adminrechte; prüfe, ob dein Benutzerordner beschreibbar ist.";
  if (/execution polic|Ausführungsrichtlinie|disabled on this system/i.test(all)) return "PowerShell darf auf diesem Rechner keine Skripte ausführen. Versuch die Installation über winget.";
  if (/No package found|Kein Paket gefunden/i.test(all)) return "winget kennt das Paket nicht. Aktualisiere winget (App Installer) oder nimm das Installationsskript.";
  const last = output.trim().split("\n").slice(-2).join(" ").slice(0, 300);
  return `Die Installation ist fehlgeschlagen${code !== null ? ` (Code ${code})` : ""}.${last ? ` Letzte Meldung: ${last}` : ""}`;
}

/** Macht Terminal-Ausgabe lesbar: Farben und Cursor-Befehle weg, Fortschrittszeilen (\r) zusammengefasst. */
export function cleanOutput(text: string): string {
  return text
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b\][^\x07]*\x07/g, "")
    .replace(/[^\n]*\r(?!\n)/g, "")
    .replace(/\r\n/g, "\n");
}

// ---------------------------------------------------------------- echte Umgebung

export function defaultDeps(): LocateDeps {
  return {
    platform: process.platform,
    env: process.env,
    home: homedir(),
    exists: (p) => {
      try {
        return existsSync(p) && statSync(p).isFile();
      } catch {
        return false;
      }
    },
    readText: (p) => {
      try {
        return readFileSync(p, "utf8").slice(0, 20_000);
      } catch {
        return null;
      }
    },
    run: (launch, args, timeoutMs) => runCapture(launch, args, timeoutMs),
  };
}
