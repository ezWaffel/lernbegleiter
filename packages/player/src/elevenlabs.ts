/**
 * ElevenLabs als freiwillige Stimme. Jeder Nutzer trägt seinen eigenen API-Schlüssel ein; er bleibt
 * in seinem Browser (localStorage) und geht direkt an ElevenLabs - nie an den Server, nie an Claude.
 */
import type { VoiceChoice } from "./player.js";
import { ClipSpeech, type CheckResult, type Clip } from "./speech.js";

export const ELEVENLABS_API = "https://api.elevenlabs.io";

export interface ElevenLabsSettings {
  apiKey: string;
  voiceId: string;
  modelId: string;
}

/** Fertige Stimmen von ElevenLabs, die mit den Mehrsprachen-Modellen auch Deutsch sprechen. */
export const PREMADE_VOICES: readonly { id: string; name: string }[] = [
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George (warm, männlich)" },
  { id: "XB0fDUnXU5powFXDhCwa", name: "Charlotte (ruhig, weiblich)" },
  { id: "onwK4e9ZLuTAKqWW03F9", name: "Daniel (sachlich, männlich)" },
  { id: "EXAVITQu4vr4xnYDXfHM", name: "Sarah (freundlich, weiblich)" },
  { id: "pNInz6obpgDQGcFmaJgB", name: "Adam (tief, männlich)" },
  { id: "21m00Tcm4TlvDq8ikWAM", name: "Rachel (klar, weiblich)" },
];

export const MODELS: readonly { id: string; name: string }[] = [
  { id: "eleven_multilingual_v2", name: "Beste Qualität (Multilingual v2)" },
  { id: "eleven_flash_v2_5", name: "Schneller und günstiger (Flash v2.5)" },
];

export const DEFAULT_SETTINGS: Omit<ElevenLabsSettings, "apiKey"> = { voiceId: PREMADE_VOICES[0]!.id, modelId: MODELS[0]!.id };

/** Fehler von ElevenLabs in Worten, die ein Nutzer versteht. */
export function explainError(status: number, body: string): string {
  let code = "";
  let message = "";
  try {
    const detail = (JSON.parse(body) as { detail?: { status?: string; code?: string; message?: string } | string }).detail;
    if (typeof detail === "string") message = detail;
    else {
      code = `${detail?.status ?? ""} ${detail?.code ?? ""}`;
      message = detail?.message ?? "";
    }
  } catch {
    /* kein JSON */
  }
  const all = `${code} ${message}`.toLowerCase();
  if (/quota|credit|limit_reached/.test(all)) return "Dein ElevenLabs-Guthaben ist aufgebraucht.";
  if (/invalid_api_key|unauthorized|invalid api key/.test(all) || (status === 401 && !/permission/.test(all))) return "ElevenLabs hat den Schlüssel abgelehnt.";
  if (/permission/.test(all)) return "Dem Schlüssel fehlt die Berechtigung für Sprachausgabe.";
  if (/voice_not_found|voice not found/.test(all) || status === 404) return "Diese ElevenLabs-Stimme gibt es nicht (mehr).";
  if (status === 429) return "ElevenLabs ist gerade überlastet oder das Limit ist erreicht.";
  if (/unusual_activity|free tier|detected_unusual/.test(all)) return "ElevenLabs hat den kostenlosen Zugang hier gesperrt.";
  return `ElevenLabs antwortet mit einem Fehler (${status}).`;
}

export interface ElevenLabsOptions extends ElevenLabsSettings {
  volume?: number;
  /** Für Tests austauschbar. */
  fetch?: typeof fetch;
  /** Schon geprüft: check() verzichtet auf den Probesatz. */
  trusted?: boolean;
}

/** Baut die Anfrage für einen Satz. */
export function speechRequest(s: ElevenLabsSettings, text: string): { url: string; init: RequestInit } {
  const body: Record<string, unknown> = { text, model_id: s.modelId };
  // Nur die Flash- und Turbo-Modelle kennen eine feste Sprache, die anderen erkennen sie selbst.
  if (/flash|turbo/.test(s.modelId)) body.language_code = "de";
  return {
    url: `${ELEVENLABS_API}/v1/text-to-speech/${encodeURIComponent(s.voiceId)}?output_format=mp3_44100_128`,
    init: {
      method: "POST",
      headers: { "xi-api-key": s.apiKey, "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify(body),
    },
  };
}

/** Schon erfolgreich geprüfte Einstellungen, damit der Probesatz nicht doppelt kostet. */
const verified = new Set<string>();
const keyOf = (s: ElevenLabsSettings) => `${s.apiKey}|${s.voiceId}|${s.modelId}`;

export class ElevenLabsSpeech extends ClipSpeech {
  readonly #s: ElevenLabsSettings;
  readonly #fetch: typeof fetch;
  readonly #trusted: boolean;

  constructor(options: ElevenLabsOptions) {
    super(options.volume ?? 1);
    this.#trusted = options.trusted ?? false;
    this.#s = { apiKey: options.apiKey.trim(), voiceId: options.voiceId, modelId: options.modelId };
    this.#fetch = options.fetch ?? ((...a) => fetch(...a));
    // Abgerechnet wird pro Zeichen: nur die nächsten zwei Sätze vorab erzeugen.
    this.prepareAhead = 2;
  }

  protected async fetchClip(text: string): Promise<Clip> {
    const { url, init } = speechRequest(this.#s, text);
    let res: Response;
    try {
      res = await this.#fetch(url, init);
    } catch (error) {
      this.lastError = "ElevenLabs ist nicht erreichbar.";
      throw error;
    }
    if (!res.ok) {
      this.lastError = explainError(res.status, await res.text().catch(() => ""));
      throw new Error(this.lastError);
    }
    return { data: await res.arrayBuffer(), mime: res.headers.get("content-type")?.split(";")[0] || "audio/mpeg" };
  }

  async check(): Promise<CheckResult> {
    if (!this.#s.apiKey) return { ok: false, reason: "Für ElevenLabs fehlt der API-Schlüssel." };
    if (this.#trusted || verified.has(keyOf(this.#s))) return { ok: true };
    try {
      await this.clip("Hallo.");
      verified.add(keyOf(this.#s));
      return { ok: true };
    } catch {
      return { ok: false, reason: this.lastError ?? "ElevenLabs lässt sich nicht erreichen." };
    }
  }
}

// ------------------------------------------------------------------- Einstellungen im Browser

export function loadSettings(storageKey: string): ElevenLabsSettings | null {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Partial<ElevenLabsSettings> | null;
    if (!raw?.apiKey) return null;
    return { apiKey: raw.apiKey, voiceId: raw.voiceId || DEFAULT_SETTINGS.voiceId, modelId: raw.modelId || DEFAULT_SETTINGS.modelId };
  } catch {
    return null;
  }
}

function saveSettings(storageKey: string, s: ElevenLabsSettings | null): void {
  try {
    if (s) localStorage.setItem(storageKey, JSON.stringify(s));
    else localStorage.removeItem(storageKey);
  } catch {
    /* gesperrt: dann gilt der Schlüssel nur bis zum Schließen */
  }
}

/** Die eigenen Stimmen des Kontos, falls der Schlüssel sie auflisten darf. */
async function listVoices(apiKey: string, doFetch: typeof fetch): Promise<{ id: string; name: string }[]> {
  const res = await doFetch(`${ELEVENLABS_API}/v1/voices`, { headers: { "xi-api-key": apiKey } });
  if (!res.ok) throw new Error(explainError(res.status, await res.text().catch(() => "")));
  const data = (await res.json()) as { voices?: { voice_id: string; name: string; category?: string }[] };
  return (data.voices ?? []).map((v) => ({ id: v.voice_id, name: v.category === "premade" ? v.name : `${v.name} (eigene)` }));
}

export interface ElevenLabsChoiceOptions {
  volume?: number;
  /** Unter diesem Schlüssel liegen die Einstellungen in localStorage. */
  storageKey?: string;
  fetch?: typeof fetch;
  /**
   * Statt des Formulars im Player: eigene Einrichtung (zum Beispiel die Einstellungen einer App).
   * true = eingerichtet, false = abgebrochen.
   */
  configure?: (host: HTMLElement) => Promise<boolean>;
}

interface FormContext {
  storageKey: string;
  doFetch: typeof fetch;
  current: () => ElevenLabsSettings | null;
  setSession: (s: ElevenLabsSettings | null) => void;
  /** Mit "Abbrechen"-Knopf (im Player) oder ohne (fest in einer Einstellungsseite). */
  cancel: boolean;
}

const storageKeyOf = (o: ElevenLabsChoiceOptions) => o.storageKey ?? "lernbegleiter.elevenlabs";
const fetchOf = (o: ElevenLabsChoiceOptions): typeof fetch => o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

/**
 * Das ElevenLabs-Formular fest in einer Seite (Einstellungen der App): ohne "Abbrechen", nach dem
 * Speichern oder Löschen gleich wieder da. `onChange` meldet jede gespeicherte Änderung.
 * Dieselben Einstellungen (localStorage) wie die Stimmenwahl im Player.
 */
export function mountElevenLabsSettings(host: HTMLElement, options: ElevenLabsChoiceOptions & { onChange?: (s: ElevenLabsSettings | null) => void } = {}): { refresh: () => void } {
  const storageKey = storageKeyOf(options);
  let session: ElevenLabsSettings | null = null;
  let job = 0;
  const ctx: FormContext = { storageKey, doFetch: fetchOf(options), current: () => loadSettings(storageKey) ?? session, setSession: (s) => (session = s), cancel: false };
  const mount = (note = "") => {
    const mine = ++job;
    void showForm(host, ctx, note).then((saved) => {
      if (mine !== job) return;
      options.onChange?.(ctx.current());
      mount(saved ? "Gespeichert und getestet. Die Erklärung spricht jetzt so, wenn unten im Player ElevenLabs gewählt ist." : "Der Schlüssel ist gelöscht.");
    });
  };
  mount();
  return { refresh: () => mount() };
}

/** Zeigt das Formular in `host`. true = gespeichert (und getestet), false = abgebrochen oder gelöscht. */
function showForm(host: HTMLElement, ctx: FormContext, note = ""): Promise<boolean> {
  const { storageKey, doFetch, current } = ctx;
  return new Promise<boolean>((resolve) => {
    const s = current();
    host.innerHTML = `
      <form class="setup-form">
        <h3>ElevenLabs einrichten</h3>
        <p class="hint">Mit deinem eigenen ElevenLabs-Konto klingt die Erklärung natürlicher. Der Schlüssel bleibt nur in diesem Browser
          und geht direkt an ElevenLabs. Jeder gesprochene Satz wird dorthin geschickt und über dein Konto abgerechnet.
          Den Schlüssel findest du bei ElevenLabs unter Developers &gt; API Keys.</p>
        <p class="note" role="status"></p>
        <label for="el-key">API-Schlüssel</label>
        <input id="el-key" type="password" autocomplete="off" spellcheck="false" required placeholder="sk_..." />
        <div class="pair">
          <div>
            <label for="el-voice">Stimme</label>
            <select id="el-voice"></select>
          </div>
          <div>
            <label for="el-model">Qualität</label>
            <select id="el-model"></select>
          </div>
        </div>
        <p class="error" role="alert"></p>
        <div class="row">
          <button type="submit" class="primary">Speichern und testen</button>
          <button type="button" class="secondary" data-act="voices">Meine Stimmen laden</button>
          <button type="button" class="secondary" data-act="cancel">Abbrechen</button>
          <button type="button" class="link" data-act="delete">Schlüssel löschen</button>
        </div>
      </form>`;
    host.querySelector<HTMLElement>(".note")!.textContent = note;
    host.querySelector<HTMLElement>("[data-act=cancel]")!.hidden = !ctx.cancel;
    const form = host.querySelector("form")!;
    const key = host.querySelector<HTMLInputElement>("#el-key")!;
    const voice = host.querySelector<HTMLSelectElement>("#el-voice")!;
    const model = host.querySelector<HTMLSelectElement>("#el-model")!;
    const error = host.querySelector<HTMLElement>(".error")!;
    const submit = host.querySelector<HTMLButtonElement>("button[type=submit]")!;
    const del = host.querySelector<HTMLButtonElement>("[data-act=delete]")!;

    const fill = (list: readonly { id: string; name: string }[], keep: string) => {
      voice.replaceChildren(...list.map((v) => new Option(v.name, v.id)));
      if (!list.some((v) => v.id === keep)) voice.prepend(new Option(`Gespeicherte Stimme (${keep})`, keep));
      voice.value = keep;
    };
    fill(PREMADE_VOICES, s?.voiceId ?? DEFAULT_SETTINGS.voiceId);
    model.replaceChildren(...MODELS.map((m) => new Option(m.name, m.id)));
    model.value = s?.modelId ?? DEFAULT_SETTINGS.modelId;
    key.value = s?.apiKey ?? "";
    del.hidden = !s;

    const finish = (ok: boolean) => {
      host.replaceChildren();
      resolve(ok);
    };
    const busy = (b: boolean, label?: string) => {
      for (const el of form.querySelectorAll("button, input, select")) (el as HTMLButtonElement).disabled = b;
      if (label) submit.textContent = label;
    };

    host.querySelector("[data-act=cancel]")!.addEventListener("click", () => finish(false));
    del.addEventListener("click", () => {
      saveSettings(storageKey, null);
      ctx.setSession(null);
      verified.clear();
      finish(false);
    });
    host.querySelector("[data-act=voices]")!.addEventListener("click", async () => {
      error.textContent = "";
      if (!key.value.trim()) {
        error.textContent = "Bitte zuerst den API-Schlüssel eintragen.";
        key.focus();
        return;
      }
      busy(true);
      try {
        const own = await listVoices(key.value.trim(), doFetch);
        fill(own.length ? own : PREMADE_VOICES, voice.value);
      } catch (e) {
        error.textContent = `${(e as Error).message} Die Standardstimmen kannst du trotzdem nehmen.`;
      }
      busy(false);
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      error.textContent = "";
      const next = { apiKey: key.value.trim(), voiceId: voice.value, modelId: model.value };
      if (!next.apiKey) {
        error.textContent = "Bitte den API-Schlüssel eintragen.";
        key.focus();
        return;
      }
      busy(true, "Wird getestet …");
      const probe = new ElevenLabsSpeech({ ...next, fetch: doFetch });
      const r = await probe.check();
      probe.dispose();
      busy(false, "Speichern und testen");
      if (!r.ok) {
        error.textContent = r.reason;
        key.focus();
        return;
      }
      saveSettings(storageKey, next);
      ctx.setSession(next);
      finish(true);
    });
    if (ctx.cancel) {
      // Im Player: Escape bricht ab. In einer Einstellungsseite schließt Escape den Dialog selbst.
      key.addEventListener("keydown", (e) => {
        if (e.key === "Escape") finish(false);
      });
      key.focus();
    }
  });
}

/** ElevenLabs als Eintrag für die Stimmenwahl des Players, mit Einrichtungsformular. */
export function elevenLabsVoice(options: ElevenLabsChoiceOptions = {}): VoiceChoice {
  const storageKey = storageKeyOf(options);
  const doFetch = fetchOf(options);
  let session: ElevenLabsSettings | null = null; // falls localStorage gesperrt ist
  const current = () => loadSettings(storageKey) ?? session;
  const ctx: FormContext = { storageKey, doFetch, current, setSession: (s) => (session = s), cancel: true };

  return {
    id: "elevenlabs",
    label: "ElevenLabs",
    isReady: () => current() !== null,
    // Gespeichert wird nur nach einem erfolgreichen Test: beim nächsten Öffnen nicht noch einmal (kostenpflichtig) testen.
    create: () => new ElevenLabsSpeech({ ...(current() ?? { apiKey: "", ...DEFAULT_SETTINGS }), volume: options.volume ?? 1, fetch: doFetch, trusted: true }),
    configure: options.configure ?? ((host) => showForm(host, ctx)),
  };
}
