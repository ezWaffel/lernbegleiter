import { describe, expect, it } from "vitest";
import {
  appendToPath,
  cleanOutput,
  cmdLine,
  containsDir,
  explainInstallFailure,
  isInTerminalPath,
  launchFor,
  locateClaude,
  parseRegQuery,
  parseVersion,
  parseWhich,
  shellProfileLine,
  spawnSpec,
  splitPath,
  UnsafeArgumentError,
  type Launch,
  type LocateDeps,
  type RunResult,
} from "../src/main/locate.js";

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "" });
const fail = (code: number | null, stderr = "", error?: string): RunResult => ({ code, stdout: "", stderr, ...(error ? { error } : {}) });

interface World {
  platform: NodeJS.Platform;
  files?: string[];
  /** Dateien, die es gibt, die aber nicht wie Claude Code antworten. */
  broken?: string[];
  texts?: Record<string, string>;
  which?: RunResult;
  regUser?: string;
  regSystem?: string;
  env?: NodeJS.ProcessEnv;
  loginShell?: RunResult;
}

/** Eine nachgestellte Umgebung: welche Dateien es gibt, was where/which/reg antworten. */
function world(w: World): LocateDeps & { calls: string[] } {
  const files = new Set([...(w.files ?? []), ...(w.broken ?? [])]);
  const calls: string[] = [];
  const win = w.platform === "win32";
  const home = win ? "C:\\Users\\anna" : "/home/anna";
  return {
    calls,
    platform: w.platform,
    home,
    env: w.env ?? (win ? { USERPROFILE: home, LOCALAPPDATA: `${home}\\AppData\\Local`, APPDATA: `${home}\\AppData\\Roaming`, Path: "C:\\Windows" } : { HOME: home, PATH: "/usr/bin:/bin", SHELL: "/bin/bash" }),
    exists: (p) => files.has(p),
    readText: (p) => w.texts?.[p] ?? null,
    async run(launch: Launch, args: string[]) {
      const target = launch.cmdFile ?? (launch.args[0] && /\.(c|m)?js$/.test(launch.args[0]) ? launch.args[0] : launch.command);
      calls.push([target, ...args].join(" "));
      if (args[0] === "--version") return w.broken?.includes(target) ? fail(1, "Fehler: kein Claude") : ok("2.1.0 (Claude Code)\n");
      if (launch.command === "where.exe" || launch.command === "which") return w.which ?? fail(1);
      if (launch.command === "reg.exe") {
        const value = args[1]?.startsWith("HKCU") ? w.regUser : w.regSystem;
        return value === undefined ? fail(1) : ok(`\r\n${args[1]}\r\n    Path    REG_EXPAND_SZ    ${value}\r\n\r\n`);
      }
      if (args[0] === "-lc") return w.loginShell ?? fail(1);
      return fail(1);
    },
  };
}

describe("Claude Code finden", () => {
  it("installiert und im PATH (macOS/Linux): nimmt den Treffer von which", async () => {
    const d = world({ platform: "linux", files: ["/usr/local/bin/claude"], which: ok("/usr/local/bin/claude\n") });
    const r = await locateClaude({}, d);
    expect(r.found).toMatchObject({ path: "/usr/local/bin/claude", version: "2.1.0", via: "path" });
    expect(r.savedPathFailed).toBeUndefined();
  });

  it("installiert und im PATH (Windows): nimmt den ersten startbaren Treffer von where.exe", async () => {
    const exe = "C:\\Users\\anna\\.local\\bin\\claude.exe";
    const d = world({ platform: "win32", files: [exe], which: ok(`C:\\tools\\claude\r\n${exe}\r\n`) });
    const r = await locateClaude({}, d);
    expect(r.found).toMatchObject({ path: exe, via: "path", launch: { command: exe, args: [] } });
  });

  it("der gespeicherte Pfad kommt zuerst, auch wenn PATH etwas anderes kennt", async () => {
    const d = world({ platform: "linux", files: ["/opt/claude/claude", "/usr/bin/claude"], which: ok("/usr/bin/claude\n") });
    const r = await locateClaude({ savedPath: "/opt/claude/claude" }, d);
    expect(r.found).toMatchObject({ path: "/opt/claude/claude", via: "settings" });
    expect(d.calls.some((c) => c.startsWith("/usr/bin/claude"))).toBe(false);
  });

  it("gespeicherter Pfad existiert nicht mehr: sucht weiter und meldet es", async () => {
    const d = world({ platform: "linux", files: ["/home/anna/.local/bin/claude"] });
    const r = await locateClaude({ savedPath: "/alt/weg/claude" }, d);
    expect(r.savedPathFailed).toBe("/alt/weg/claude");
    expect(r.found).toMatchObject({ path: "/home/anna/.local/bin/claude", via: "known" });
    expect(r.rejected).toContainEqual({ path: "/alt/weg/claude", reason: "nicht vorhanden" });
  });

  it("installiert, aber nicht im PATH dieses Programms: liest den PATH frisch aus der Registry", async () => {
    const exe = "C:\\Users\\anna\\Programme\\Claude\\claude.exe";
    const d = world({ platform: "win32", files: [exe], regSystem: "C:\\Windows\\system32;C:\\Windows", regUser: "%USERPROFILE%\\Programme\\Claude;" });
    const r = await locateClaude({}, d);
    expect(r.found).toMatchObject({ path: exe, via: "registry" });
  });

  it("findet die bekannten Orte unter Windows (offizielles Skript, winget, npm)", async () => {
    const home = "C:\\Users\\anna";
    for (const [file, launch] of [
      [`${home}\\.local\\bin\\claude.exe`, `${home}\\.local\\bin\\claude.exe`],
      [`${home}\\AppData\\Local\\Microsoft\\WinGet\\Links\\claude.exe`, `${home}\\AppData\\Local\\Microsoft\\WinGet\\Links\\claude.exe`],
    ] as const) {
      const r = await locateClaude({}, world({ platform: "win32", files: [file] }));
      expect(r.found).toMatchObject({ path: file, via: "known", launch: { command: launch } });
    }
    const cmd = `${home}\\AppData\\Roaming\\npm\\claude.cmd`;
    const cli = `${home}\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js`;
    const r = await locateClaude({}, world({ platform: "win32", files: [cmd, cli] }));
    // Ein .cmd startet nicht wie eine .exe: direkt das Skript dahinter mit Node.
    expect(r.found?.path).toBe(cmd);
    expect(r.found?.launch.args).toEqual([cli]);
    expect(r.found?.launch.env.ELECTRON_RUN_AS_NODE).toBe("1");
    expect(r.found?.launch.cmdFile).toBeUndefined();
  });

  it("findet die bekannten Orte unter macOS und Linux", async () => {
    for (const file of ["/home/anna/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"]) {
      expect((await locateClaude({}, world({ platform: "darwin", files: [file] }))).found?.path).toBe(file);
    }
  });

  it("überspringt Dateien, bei denen claude --version nicht klappt", async () => {
    const d = world({ platform: "linux", broken: ["/usr/bin/claude"], files: ["/home/anna/.local/bin/claude"], which: ok("/usr/bin/claude\n") });
    const r = await locateClaude({}, d);
    expect(r.found?.path).toBe("/home/anna/.local/bin/claude");
    expect(r.rejected[0]).toEqual({ path: "/usr/bin/claude", reason: "Fehler: kein Claude" });
  });

  it("nicht installiert: nichts gefunden", async () => {
    const r = await locateClaude({}, world({ platform: "win32", regUser: "C:\\x", regSystem: "C:\\Windows" }));
    expect(r.found).toBeNull();
    expect(r.savedPathFailed).toBeUndefined();
  });

  it("ohne where/which: sieht selbst im PATH nach", async () => {
    const d = world({ platform: "linux", files: ["/usr/bin/claude"], which: fail(null, "", "spawn which ENOENT") });
    expect((await locateClaude({}, d)).found).toMatchObject({ path: "/usr/bin/claude", via: "path" });
  });

  it("prüft jeden Kandidaten nur einmal", async () => {
    const file = "/home/anna/.local/bin/claude";
    const d = world({ platform: "linux", broken: [file], which: ok(`${file}\n`) });
    await locateClaude({ savedPath: file }, d);
    expect(d.calls.filter((c) => c === `${file} --version`)).toHaveLength(1);
  });

  it("mit Vorgabe (Tests) nur genau diese Datei, keine Suche", async () => {
    const d = world({ platform: "linux", files: ["/usr/bin/claude"], which: ok("/usr/bin/claude\n") });
    expect((await locateClaude({ override: "/gibt/es/nicht" }, d)).found).toBeNull();
    expect(d.calls).toEqual([]);
  });
});

describe("npm-Starter (.cmd) unter Windows sicher starten", () => {
  const deps = (files: string[], texts: Record<string, string> = {}) => ({ platform: "win32" as const, exists: (p: string) => files.includes(p), readText: (p: string) => texts[p] ?? null });

  it("nimmt das Programm, auf das der Starter zeigt", () => {
    const cmd = "C:\\npm\\claude.cmd";
    const exe = "C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe";
    const l = launchFor(cmd, deps([exe], { [cmd]: '@ECHO off\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n' }));
    expect(l).toEqual({ command: exe, args: [], env: {} });
  });

  it("geht nur notfalls über cmd.exe, und dann nur mit harmlosen Argumenten", () => {
    const l = launchFor("C:\\Tools\\claude.cmd", deps([]));
    expect(l.cmdFile).toBe("C:\\Tools\\claude.cmd");
    const spec = spawnSpec(l, ["-p", "--tools", "", "--mcp-config", "C:\\Users\\anna\\mcp.json"], "win32", { ComSpec: "C:\\Windows\\system32\\cmd.exe" });
    expect(spec.command).toBe("C:\\Windows\\system32\\cmd.exe");
    expect(spec.verbatim).toBe(true);
    expect(spec.args).toEqual(["/d", "/s", "/c", '""C:\\Tools\\claude.cmd" "-p" "--tools" "" "--mcp-config" "C:\\Users\\anna\\mcp.json""']);
    for (const bad of ["a & calc", 'x" & calc', "%PATH%", "a|b", "a>b", "a^b", "zeile\nzwei", "!x!"]) {
      expect(() => cmdLine("C:\\Tools\\claude.cmd", [bad])).toThrow(UnsafeArgumentError);
    }
  });

  it("eine .exe und Skripte gehen ohne Shell", () => {
    expect(spawnSpec({ command: "C:\\x\\claude.exe", args: [], env: {} }, ["--version"], "win32")).toEqual({ command: "C:\\x\\claude.exe", args: ["--version"], verbatim: false });
    expect(launchFor("/x/cli.js", { platform: "linux", exists: () => true, readText: () => null }).args).toEqual(["/x/cli.js"]);
  });
});

describe("PATH", () => {
  it("liest den Registry-Wert und ersetzt %VARIABLEN%", () => {
    expect(parseRegQuery("\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;C:\\x\r\n")).toBe("%USERPROFILE%\\bin;C:\\x");
    expect(parseRegQuery("ERROR: The system was unable to find the specified registry key or value.")).toBeNull();
    expect(splitPath("%USERPROFILE%\\bin;;\"C:\\Program Files\\x\";", "win32", { userprofile: "C:\\Users\\anna" })).toEqual(["C:\\Users\\anna\\bin", "C:\\Program Files\\x"]);
  });

  it("ergänzt nur, überschreibt nichts und trägt nichts doppelt ein", () => {
    expect(appendToPath("C:\\a;C:\\b", "C:\\Users\\anna\\.local\\bin", "win32")).toBe("C:\\a;C:\\b;C:\\Users\\anna\\.local\\bin");
    expect(appendToPath("C:\\a;", "C:\\neu", "win32")).toBe("C:\\a;C:\\neu");
    expect(appendToPath("", "C:\\neu", "win32")).toBe("C:\\neu");
    // Schon drin: anders geschrieben, mit Schrägstrich am Ende oder als %VARIABLE%.
    expect(appendToPath("C:\\a;c:\\users\\ANNA\\.local\\bin\\", "C:\\Users\\anna\\.local\\bin", "win32")).toBeNull();
    expect(appendToPath("%USERPROFILE%\\.local\\bin", "C:\\Users\\anna\\.local\\bin", "win32", { USERPROFILE: "C:\\Users\\anna" })).toBeNull();
    expect(appendToPath("/usr/bin:/bin", "/home/anna/.local/bin", "linux")).toBe("/usr/bin:/bin:/home/anna/.local/bin");
    expect(containsDir(["/Home/anna/bin"], "/home/anna/bin", "linux")).toBe(false);
  });

  it("weiß, ob ein neues Terminal claude findet", async () => {
    const exe = "C:\\Users\\anna\\.local\\bin\\claude.exe";
    expect(await isInTerminalPath(exe, world({ platform: "win32", regUser: "%USERPROFILE%\\.local\\bin", regSystem: "C:\\Windows" }))).toBe(true);
    expect(await isInTerminalPath(exe, world({ platform: "win32", regUser: "C:\\x", regSystem: "C:\\Windows" }))).toBe(false);
    expect(await isInTerminalPath("/home/anna/.local/bin/claude", world({ platform: "darwin" }))).toBe(false);
    expect(await isInTerminalPath("/home/anna/.local/bin/claude", world({ platform: "darwin", loginShell: ok("/home/anna/.local/bin/claude\n") }))).toBe(true);
  });

  it("schreibt eine sichere Zeile für die Shell", () => {
    expect(shellProfileLine("/home/anna/.local/bin")).toBe('export PATH="$PATH:/home/anna/.local/bin"');
    expect(shellProfileLine('/x/$(rm)"`')).toBe('export PATH="$PATH:/x/\\$(rm)\\"\\`"');
  });
});

describe("Ausgaben verstehen", () => {
  it("liest Versionen und where/which", () => {
    expect(parseVersion("2.0.31 (Claude Code)\n")).toBe("2.0.31");
    expect(parseVersion("command not found")).toBeNull();
    expect(parseWhich("C:\\npm\\claude\r\nC:\\npm\\claude.cmd\r\n", "win32")).toEqual(["C:\\npm\\claude.cmd"]);
    expect(parseWhich("/usr/bin/claude\n", "linux")).toEqual(["/usr/bin/claude"]);
  });

  it("erklärt eine gescheiterte Installation verständlich", () => {
    expect(explainInstallFailure("curl: (6) Could not resolve host: claude.ai", 0)).toMatch(/Internetverbindung/);
    expect(explainInstallFailure("irm : The remote name could not be resolved: 'claude.ai'", 1)).toMatch(/Internetverbindung/);
    expect(explainInstallFailure("", null, "spawn winget.exe ENOENT")).toMatch(/fehlt auf diesem Rechner/);
    expect(explainInstallFailure("", null, "abgebrochen")).toMatch(/abgebrochen/);
    expect(explainInstallFailure("Irgendwas\nGanz am Ende", 3)).toBe("Die Installation ist fehlgeschlagen (Code 3). Letzte Meldung: Irgendwas Ganz am Ende");
  });

  it("macht Terminal-Ausgabe lesbar", () => {
    expect(cleanOutput("\x1b[32mOK\x1b[0m\r\n10%\r50%\r100%\nfertig")).toBe("OK\n100%\nfertig");
  });
});
