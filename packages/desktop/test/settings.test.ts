import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Connections } from "../src/main/connections.js";
import type { Launch, LocateDeps, RunResult } from "../src/main/locate.js";
import { isApiKey, SecretBox, SettingsStore } from "../src/main/settings.js";
import type { ConnectionEvent } from "../src/shared.js";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "lb-settings-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";

describe("Einstellungen und API-Schlüssel", () => {
  it("speichert Einstellungen und entfernt Gelöschtes", () => {
    const dir = tmp();
    const s = new SettingsStore(join(dir, "settings.json"));
    s.update({ claudePath: "/x/claude", mode: "api-key" });
    s.update({ mode: undefined });
    expect(new SettingsStore(join(dir, "settings.json")).get()).toEqual({ claudePath: "/x/claude" });
  });

  it("verschlüsselt den Schlüssel; im Klartext steht er nirgends", () => {
    const dir = tmp();
    const box = new SecretBox(dir);
    const sealed = box.seal(KEY);
    expect(sealed.startsWith("aes:")).toBe(true);
    expect(sealed).not.toContain("abcdefghij");
    expect(box.open(sealed)).toBe(KEY);
    // Ohne die Schlüsseldatei (anderer Rechner, gelöscht) lässt er sich nicht öffnen.
    expect(new SecretBox(tmp()).open(sealed)).toBeNull();
    expect(box.open("aes:kaputt")).toBeNull();
  });

  it("nimmt den Schlüsselbund des Systems, wenn es ihn gibt", () => {
    const system = { encrypt: (t: string) => Buffer.from([...t].reverse().join("")), decrypt: (b: Buffer) => [...b.toString()].reverse().join("") };
    const sealed = new SecretBox(tmp(), system).seal(KEY);
    expect(sealed.startsWith("sys:")).toBe(true);
    expect(new SecretBox(tmp(), system).open(sealed)).toBe(KEY);
    // In der Web-Version gibt es den Schlüsselbund nicht.
    expect(new SecretBox(tmp(), null).open(sealed)).toBeNull();
  });

  it("prüft nur die Form des Schlüssels", () => {
    expect(isApiKey(KEY)).toBe(true);
    expect(isApiKey("sk-ant-kurz")).toBe(false);
    expect(isApiKey(`${KEY} && rm -rf /`)).toBe(false);
  });
});

/** Eine Umgebung, in der Claude Code unter /bin/claude liegt (oder nicht) und angemeldet ist (oder nicht). */
function deps(o: { installed?: boolean; loggedIn?: boolean; envSeen?: NodeJS.ProcessEnv[] } = {}): LocateDeps {
  return {
    platform: "linux",
    env: { HOME: "/home/anna", PATH: "/bin" },
    home: "/home/anna",
    exists: (p) => o.installed !== false && p === "/bin/claude",
    readText: () => null,
    async run(launch: Launch, args: string[]): Promise<RunResult> {
      if (launch.command === "which") return o.installed === false ? { code: 1, stdout: "", stderr: "" } : { code: 0, stdout: "/bin/claude\n", stderr: "" };
      if (args[0] === "--version") return { code: 0, stdout: "2.1.0 (Claude Code)", stderr: "" };
      if (args[0] === "auth") {
        o.envSeen?.push(launch.baseEnv ?? {});
        return { code: o.loggedIn === false ? 1 : 0, stdout: "", stderr: "" };
      }
      return { code: 1, stdout: "", stderr: "" };
    },
  };
}

function connections(d: LocateDeps, dir = tmp()) {
  const events: ConnectionEvent[] = [];
  const settings = new SettingsStore(join(dir, "settings.json"));
  const c = new Connections({ settings, secrets: new SecretBox(dir), emit: (e) => events.push(e), deps: d });
  return { c, settings, events, dir };
}

describe("Verbindungen", () => {
  it("bereit: merkt sich den vollen Pfad und startet nur noch darüber", async () => {
    const { c, settings } = connections(deps());
    await c.refresh();
    expect(c.info().claude).toMatchObject({ state: "ready", path: "/bin/claude", version: "2.1.0", via: "path", inTerminalPath: true, loggedIn: true });
    expect(settings.get().claudePath).toBe("/bin/claude");
    const r = c.resolve();
    expect(r.ok && r.launch.command).toBe("/bin/claude");
  });

  it("nicht installiert und nicht angemeldet: sagt, was fehlt", async () => {
    const missing = connections(deps({ installed: false })).c;
    await missing.refresh();
    expect(missing.info().claude.state).toBe("missing");
    expect(missing.resolve()).toMatchObject({ ok: false, kind: "missing" });

    const out = connections(deps({ loggedIn: false })).c;
    await out.refresh();
    expect(out.info().claude.state).toBe("logged-out");
    expect(out.resolve()).toMatchObject({ ok: false, kind: "login" });
  });

  it("mit dem Abo geht ein API-Schlüssel aus der Umgebung nicht an Claude Code", async () => {
    const before = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "sk-ant-aus-der-umgebung";
    try {
      const seen: NodeJS.ProcessEnv[] = [];
      const { c } = connections(deps({ envSeen: seen }));
      await c.refresh();
      const r = c.resolve();
      expect(r.ok && r.env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(seen[0]?.ANTHROPIC_API_KEY).toBeUndefined();
    } finally {
      if (before === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = before;
    }
  });

  it("kein stiller Wechsel: der Schlüssel wird erst aktiv, wenn man ihn wählt", async () => {
    const { c, dir } = connections(deps({ loggedIn: false }));
    await c.refresh();
    expect(c.setMode("api-key").ok).toBe(false);
    expect(c.saveApiKey("falsch").ok).toBe(false);
    expect(c.saveApiKey(KEY).ok).toBe(true);
    // Gespeichert, aber nicht aktiv: Claude Code bleibt beim (nicht angemeldeten) Abo.
    expect(c.info()).toMatchObject({ mode: "claude-code", ready: false, apiKey: { stored: true, readable: true, masked: "sk-ant-…6789" } });
    expect(c.resolve()).toMatchObject({ ok: false, kind: "login" });
    expect(readFileSync(join(dir, "settings.json"), "utf8")).not.toContain("abcdefghij");

    expect(c.setMode("api-key").ok).toBe(true);
    const r = c.resolve();
    expect(r.ok && r.env.ANTHROPIC_API_KEY).toBe(KEY);
    expect(c.info().ready).toBe(true);

    // Löschen des aktiven Schlüssels führt zurück zum Abo (das kostet nichts extra).
    expect(c.deleteApiKey().info).toMatchObject({ mode: "claude-code", apiKey: { stored: false } });
  });

  it("gespeicherter Pfad existiert nicht mehr: nimmt den neuen Fund und speichert ihn", async () => {
    const { c, settings } = connections(deps());
    settings.update({ claudePath: "/weg/claude" });
    await c.refresh();
    expect(c.info().claude).toMatchObject({ state: "ready", path: "/bin/claude", savedPathFailed: "/weg/claude" });
    expect(settings.get().claudePath).toBe("/bin/claude");
  });

  it("Pfad von Hand: nur absolute Pfade, die wirklich Claude Code sind", async () => {
    const { c, settings } = connections(deps());
    expect((await c.setClaudePath("claude")).ok).toBe(false);
    expect((await c.setClaudePath("/gibt/es/nicht")).message).toMatch(/nicht vorhanden/);
    const r = await c.setClaudePath('"/bin/claude"');
    expect(r.ok).toBe(true);
    expect(settings.get().claudePath).toBe("/bin/claude");
    expect(r.info.claude.via).toBe("settings");
  });

  it("meldet jede Änderung ans Fenster", async () => {
    const { c, events } = connections(deps());
    await c.refresh();
    const states = events.filter((e) => e.type === "info").map((e) => (e.type === "info" ? e.info.claude.state : ""));
    expect(states).toEqual(["searching", "ready"]);
  });
});
