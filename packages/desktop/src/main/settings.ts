/**
 * Einstellungen der App (settings.json im Datenordner) und der eigene API-Schlüssel, verschlüsselt.
 *
 * Verschlüsselt wird in der Desktop-App mit dem Schlüsselbund des Systems (Electron safeStorage:
 * Windows DPAPI, macOS Schlüsselbund, Linux Secret Service). Wo es den nicht gibt (Web-Version, Linux
 * ohne Schlüsselbund), mit AES-256-GCM und einem zufälligen Schlüssel in einer eigenen Datei, die nur
 * der Benutzer lesen darf. Das hält den Schlüssel aus Kopien von settings.json heraus, schützt aber
 * nicht vor jemandem, der als derselbe Benutzer am Rechner sitzt.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ConnectionMode } from "../shared.js";

export interface Settings {
  /** Voller Pfad zu Claude Code (zuletzt gefunden oder von Hand gewählt). */
  claudePath?: string;
  /** Welche Verbindung aktiv ist. Wechselt nie von selbst zum API-Schlüssel. */
  mode?: ConnectionMode;
  /** Der API-Schlüssel, verschlüsselt ("sys:..." oder "aes:..."). */
  apiKey?: string;
  /** Die letzten Zeichen des Schlüssels, um ihn maskiert zu zeigen. */
  apiKeyHint?: string;
}

export class SettingsStore {
  readonly #file: string;
  #data: Settings;

  constructor(file: string) {
    this.#file = file;
    this.#data = this.#read();
  }

  #read(): Settings {
    try {
      const v = JSON.parse(readFileSync(this.#file, "utf8")) as unknown;
      return v && typeof v === "object" ? (v as Settings) : {};
    } catch {
      return {};
    }
  }

  get(): Readonly<Settings> {
    return this.#data;
  }

  update(patch: Partial<Record<keyof Settings, string | undefined>>): Settings {
    // Frisch lesen: Desktop-App und Web-Version teilen sich die Datei.
    const next: Record<string, unknown> = { ...this.#read(), ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    mkdirSync(dirname(this.#file), { recursive: true });
    const tmp = `${this.#file}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(tmp, this.#file);
    this.#data = next as Settings;
    return this.#data;
  }
}

/** Verschlüsselung mit dem System (in der Desktop-App: Electron safeStorage). */
export interface SystemCipher {
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

export class SecretBox {
  readonly #keyFile: string;
  readonly #system: SystemCipher | null;

  constructor(dataDir: string, system: SystemCipher | null = null) {
    this.#keyFile = join(dataDir, "geheim.key");
    this.#system = system;
  }

  #key(create: boolean): Buffer | null {
    if (existsSync(this.#keyFile)) {
      const k = Buffer.from(readFileSync(this.#keyFile, "utf8").trim(), "base64");
      if (k.length === 32) return k;
    }
    if (!create) return null;
    const k = randomBytes(32);
    mkdirSync(dirname(this.#keyFile), { recursive: true });
    writeFileSync(this.#keyFile, k.toString("base64"), { mode: 0o600 });
    return k;
  }

  seal(text: string): string {
    if (this.#system) return `sys:${this.#system.encrypt(text).toString("base64")}`;
    const key = this.#key(true)!;
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return `aes:${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
  }

  /** `null`: lässt sich hier nicht entschlüsseln (zum Beispiel in der Desktop-App gespeichert, hier die Web-Version). */
  open(sealed: string): string | null {
    try {
      if (sealed.startsWith("sys:")) return this.#system ? this.#system.decrypt(Buffer.from(sealed.slice(4), "base64")) : null;
      if (sealed.startsWith("aes:")) {
        const key = this.#key(false);
        if (!key) return null;
        const raw = Buffer.from(sealed.slice(4), "base64");
        const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
        d.setAuthTag(raw.subarray(12, 28));
        return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
      }
    } catch {
      return null;
    }
    return null;
  }
}

/** Sieht aus wie ein Anthropic-API-Schlüssel? Geprüft wird nur die Form, nichts geht ins Netz. */
export const isApiKey = (key: string): boolean => /^sk-ant-[A-Za-z0-9_-]{20,250}$/.test(key);

/** "sk-ant-…AbCd": genug, um den Schlüssel wiederzuerkennen, zu wenig, um ihn zu benutzen. */
export const maskKey = (hint: string): string => `sk-ant-…${hint}`;
export const keyHint = (key: string): string => key.slice(-4);
