/** Sprachausgabe: die Systemstimme (Web Speech API) und Thorsten (Piper, im Browser gerechnet). */
import { countWords } from "./model.js";
import { piperCore, type CoreScope } from "./piper-core.js";

export type SpeechResult = "ended" | "failed" | "cancelled";

export interface Utterance {
  done: Promise<SpeechResult>;
  cancel(): void;
}

export type CheckResult = { ok: true } | { ok: false; reason: string };
/** Fortschritt beim ersten Laden, in Bytes. */
export type LoadProgress = (loaded: number, total: number) => void;

export interface SpeechDriver {
  /** Gibt es hier eine nutzbare Stimme? Lädt sie, falls nötig, und meldet den Fortschritt. */
  check(lang: string, onProgress?: LoadProgress): Promise<CheckResult>;
  speak(text: string, options: { lang: string; rate: number }): Utterance;
  /** Optional: die nächsten Sätze schon vorbereiten, damit zwischen Sätzen keine Pause entsteht. */
  prepare?(texts: string[], lang: string): void;
  /** Optional: beim Klick auf Start aufgerufen, solange der Browser Ton erlaubt. */
  unlock?(): void;
  /** Optional: aufräumen, wenn die Stimme nicht mehr gebraucht wird. */
  dispose?(): void;
  /** Optional: warum das letzte Sprechen scheiterte, in Worten für den Nutzer. */
  lastError?: string | undefined;
  /** Optional: Lautstärke von 0 bis 1 für alles, was ab jetzt gesprochen wird. */
  setVolume?(volume: number): void;
  /** true: setVolume wirkt sofort, auch mitten im Satz. Sonst erst ab dem nächsten Satz. */
  readonly liveVolume?: boolean;
}

/** Hält eine Lautstärke zwischen 0 und 1. */
export const clampVolume = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Das Nötigste einer Stimme, damit sich die Auswahl ohne Browser prüfen lässt. */
export interface VoiceInfo {
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

/**
 * Wählt die Systemstimme: zuerst Stimmen mit "Natural" im Namen (auf dem Gerät vor online),
 * dann andere Stimmen auf dem Gerät, die Standardstimme des Systems nur als letzten Ausweg.
 * Andere Online-Stimmen werden nie genommen.
 */
export function pickVoice<V extends VoiceInfo>(voices: readonly V[], lang: string): V | null {
  const want = lang.toLowerCase().replace("_", "-");
  const base = want.slice(0, 2);
  const sameLang = voices.filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith(base));
  const natural = (v: V) => /\bnatural\b/i.test(v.name);
  const usable = sameLang.filter((v) => v.localService || natural(v));
  const score = (v: V) =>
    (natural(v) ? 0 : 4) + (natural(v) && !v.localService ? 2 : 0) + (v.default ? 1 : 0) + (v.lang.toLowerCase().replace("_", "-") === want ? 0 : 0.5);
  return [...usable].sort((a, b) => score(a) - score(b))[0] ?? null;
}

/** Die Systemstimme über die Web Speech API, abgesichert gegen ihre bekannten Aussetzer. */
export class WebSpeech implements SpeechDriver {
  #volume: number;
  /** Die Web Speech API übernimmt die Lautstärke erst beim nächsten Satz. */
  readonly liveVolume = false;
  /** Chrome verliert Äußerungen, auf die niemand mehr verweist - dann kommt nie ein Ende. */
  #alive: SpeechSynthesisUtterance | null = null;

  constructor(volume = 1) {
    this.#volume = clampVolume(volume);
  }

  setVolume(volume: number): void {
    this.#volume = clampVolume(volume);
  }

  get #synth(): SpeechSynthesis | null {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined"
      ? window.speechSynthesis
      : null;
  }

  #voice(lang: string): SpeechSynthesisVoice | null {
    return pickVoice(this.#synth?.getVoices() ?? [], lang);
  }

  async check(lang: string): Promise<CheckResult> {
    const synth = this.#synth;
    if (!synth) return { ok: false, reason: "Sprachausgabe gibt es hier nicht. Die Erklärung läuft stumm mit Untertiteln." };
    // Die Stimmenliste kommt in vielen Browsern erst verzögert.
    for (let i = 0; i < 15 && synth.getVoices().length === 0; i++) await wait(100);
    if (this.#voice(lang)) return { ok: true };
    return { ok: false, reason: "Auf diesem Gerät ist keine passende Stimme installiert. Die Erklärung läuft stumm mit Untertiteln." };
  }

  speak(text: string, options: { lang: string; rate: number }): Utterance {
    const synth = this.#synth;
    if (!synth) return { done: Promise.resolve("failed"), cancel() {} };
    const u = new SpeechSynthesisUtterance(text);
    u.lang = options.lang;
    u.rate = options.rate;
    u.volume = this.#volume;
    const voice = this.#voice(options.lang);
    if (voice) u.voice = voice;
    this.#alive = u;

    let finish!: (r: SpeechResult) => void;
    const done = new Promise<SpeechResult>((resolve) => {
      finish = resolve;
    });
    let timer: ReturnType<typeof setTimeout>;
    const settle = (r: SpeechResult) => {
      clearTimeout(timer);
      u.onstart = u.onend = u.onerror = null;
      if (this.#alive === u) this.#alive = null;
      finish(r);
    };
    // Kommt kein Start, darf oder kann hier nicht gesprochen werden. Kommt kein Ende, geht es trotzdem weiter.
    // Online-Stimmen brauchen für den Start etwas länger.
    const limit = 5000 + (countWords(text) / 80) * 60_000 / options.rate;
    timer = setTimeout(() => {
      synth.cancel();
      settle("failed");
    }, voice && !voice.localService ? 8000 : 4000);
    u.onstart = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        synth.cancel();
        settle("ended");
      }, limit);
    };
    u.onend = () => settle("ended");
    u.onerror = (e) => settle(e.error === "canceled" || e.error === "interrupted" ? "cancelled" : "failed");

    synth.cancel();
    // Ein hängengebliebenes pause() einer früheren Seite würde alles blockieren.
    if (synth.paused) synth.resume();
    synth.speak(u);
    return {
      done,
      cancel: () => {
        settle("cancelled");
        synth.cancel();
      },
    };
  }
}

// ------------------------------------------------------------------- Thorsten (Piper)

type CoreReply = { id: number; type: "progress"; loaded: number; total: number } | { id: number; type: "done"; wav?: ArrayBuffer } | { id: number; type: "error"; message: string };

/** Verbindung zum Rechenteil, im Worker oder notfalls im Hauptthread. */
class Core {
  readonly #send: (message: unknown) => void;
  readonly #pending = new Map<number, { resolve: (wav?: ArrayBuffer) => void; reject: (e: Error) => void; progress?: LoadProgress }>();
  readonly #stop: () => void;
  #next = 1;
  readonly inWorker: boolean;

  private constructor(send: (m: unknown) => void, stop: () => void, inWorker: boolean) {
    this.#send = send;
    this.#stop = stop;
    this.inWorker = inWorker;
  }

  receive(r: CoreReply): void {
    const p = this.#pending.get(r.id);
    if (!p) return;
    if (r.type === "progress") return p.progress?.(r.loaded, r.total);
    this.#pending.delete(r.id);
    if (r.type === "done") p.resolve(r.wav);
    else p.reject(new Error(r.message));
  }

  call(message: Record<string, unknown>, progress?: LoadProgress): Promise<ArrayBuffer | undefined> {
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, ...(progress ? { progress } : {}) });
      this.#send({ ...message, id });
    });
  }

  fail(error: Error): void {
    for (const p of this.#pending.values()) p.reject(error);
    this.#pending.clear();
  }

  dispose(): void {
    this.fail(new Error("beendet"));
    this.#stop();
  }

  /** Erst einen Worker versuchen. Verbietet die Umgebung das (z. B. die Sandbox im Chat), im Hauptthread rechnen. */
  static async start(): Promise<Core> {
    try {
      const source = `(${piperCore.toString()})(self);`;
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      const worker = new Worker(url, { type: "module", name: "lernbegleiter-stimme" });
      const core = new Core((m) => worker.postMessage(m), () => worker.terminate(), true);
      worker.onmessage = (e: MessageEvent<CoreReply>) => core.receive(e.data);
      worker.onerror = (e) => {
        e.preventDefault?.();
        core.fail(new Error(e.message || "Worker-Fehler"));
      };
      await Promise.race([core.call({ type: "ping" }), wait(3000).then(() => Promise.reject(new Error("Worker antwortet nicht")))]);
      URL.revokeObjectURL(url);
      return core;
    } catch (error) {
      console.warn("[Lernbegleiter] Kein Web Worker möglich, die Stimme rechnet im Hauptthread:", error);
    }
    const scope: CoreScope = { onmessage: null, postMessage: (m) => queueMicrotask(() => core.receive(m as CoreReply)) };
    const core = new Core((m) => queueMicrotask(() => scope.onmessage?.({ data: m })), () => {}, false);
    piperCore(scope);
    return core;
  }
}

/** Audio als data:-Adresse: blob:-Adressen verbietet die Sandbox im Chat für Audio, data: nicht. */
function dataUrl(bytes: ArrayBuffer, mime: string): string {
  const view = new Uint8Array(bytes);
  let text = "";
  for (let i = 0; i < view.length; i += 0x8000) text += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(text)}`;
}

/** Ein Zehntel Sekunde Stille, um den Ton beim Klick freizuschalten. */
const SILENCE = (() => {
  const rate = 8000;
  const samples = rate / 10;
  const buf = new DataView(new ArrayBuffer(44 + samples * 2));
  const str = (at: number, s: string) => [...s].forEach((c, i) => buf.setUint8(at + i, c.charCodeAt(0)));
  str(0, "RIFF");
  buf.setUint32(4, 36 + samples * 2, true);
  str(8, "WAVEfmt ");
  buf.setUint32(16, 16, true);
  buf.setUint16(20, 1, true);
  buf.setUint16(22, 1, true);
  buf.setUint32(24, rate, true);
  buf.setUint32(28, rate * 2, true);
  buf.setUint16(32, 2, true);
  buf.setUint16(34, 16, true);
  str(36, "data");
  buf.setUint32(40, samples * 2, true);
  return buf.buffer;
})();

export interface Clip {
  data: ArrayBuffer;
  mime: string;
}

/**
 * Grundlage für Stimmen, die fertige Audioclips liefern (Thorsten, ElevenLabs): Zwischenspeicher,
 * Vorbereiten der nächsten Sätze, Abspielen über ein Audio-Element, Freischalten beim Klick.
 */
export abstract class ClipSpeech implements SpeechDriver {
  #volume: number;
  /** Fertige Clips laufen über ein Audio-Element: die Lautstärke wirkt sofort. */
  readonly liveVolume = true;
  #speaking = false;
  readonly #cache = new Map<string, Promise<Clip>>();
  #audio: HTMLAudioElement | null = null;
  /** Wie viele kommende Sätze vorab erzeugt werden. */
  protected prepareAhead = 6;
  /** Warum die letzte Anfrage scheiterte, in Worten für den Nutzer. */
  lastError: string | undefined;

  protected constructor(volume = 1) {
    this.#volume = clampVolume(volume);
  }

  setVolume(volume: number): void {
    this.#volume = clampVolume(volume);
    if (this.#audio && this.#speaking) this.#audio.volume = this.#volume;
  }

  /** Erzeugt den Clip für einen Satz. */
  protected abstract fetchClip(text: string): Promise<Clip>;
  abstract check(lang: string, onProgress?: LoadProgress): Promise<CheckResult>;

  get #player(): HTMLAudioElement {
    this.#audio ??= new Audio();
    return this.#audio;
  }

  protected clip(text: string): Promise<Clip> {
    let made = this.#cache.get(text);
    if (!made) {
      made = this.fetchClip(text);
      this.#cache.set(text, made);
      made.catch(() => this.#cache.delete(text));
      while (this.#cache.size > 40) this.#cache.delete(this.#cache.keys().next().value!);
    }
    return made;
  }

  prepare(texts: string[]): void {
    for (const t of texts.slice(0, this.prepareAhead)) if (t.trim()) void this.clip(t).catch(() => {});
  }

  unlock(): void {
    const a = this.#player;
    a.src = dataUrl(SILENCE, "audio/wav");
    a.volume = 0;
    void a.play().catch(() => {});
  }

  speak(text: string, options: { lang: string; rate: number }): Utterance {
    const a = this.#player;
    let settled = false;
    let finish!: (r: SpeechResult) => void;
    const done = new Promise<SpeechResult>((resolve) => {
      finish = resolve;
    });
    const settle = (r: SpeechResult) => {
      if (settled) return;
      settled = true;
      this.#speaking = false;
      clearTimeout(timer);
      a.onended = a.onerror = null;
      finish(r);
    };
    // Dauert es zu lange oder endet das Abspielen nie, geht es trotzdem weiter.
    const timer = setTimeout(() => settle("failed"), 60_000);
    void (async () => {
      try {
        const clip = await this.clip(text);
        if (settled) return;
        a.pause();
        a.src = dataUrl(clip.data, clip.mime);
        a.playbackRate = options.rate;
        a.preservesPitch = true;
        a.volume = this.#volume;
        this.#speaking = true;
        a.onended = () => settle("ended");
        a.onerror = () => settle("failed");
        await a.play();
      } catch (error) {
        if (!settled) console.warn("[Lernbegleiter] Die Stimme konnte nicht sprechen:", error);
        settle("failed");
      }
    })();
    return {
      done,
      cancel: () => {
        settle("cancelled");
        a.pause();
      },
    };
  }

  dispose(): void {
    this.#audio?.pause();
    this.#cache.clear();
  }
}

export interface PiperOptions {
  /** Standard: de_DE-thorsten-medium (etwa 63 MB, wird einmal geladen und in IndexedDB gespeichert). */
  voiceId?: string;
  volume?: number;
}

/**
 * Die Stimme "Thorsten" über @diffusionstudio/vits-web. Lädt beim ersten Mal das Modell und
 * rechnet dann im Browser, satzweise, bevorzugt in einem Web Worker. Braucht Netzwerk beim ersten
 * Laden (jsdelivr, cdnjs, huggingface) und WebAssembly.
 */
export class PiperSpeech extends ClipSpeech {
  readonly #voiceId: string;
  #core: Promise<Core> | null = null;

  constructor(options: PiperOptions = {}) {
    super(options.volume ?? 1);
    this.#voiceId = options.voiceId ?? "de_DE-thorsten-medium";
  }

  #start(): Promise<Core> {
    this.#core ??= Core.start();
    return this.#core;
  }

  protected async fetchClip(text: string): Promise<Clip> {
    const core = await this.#start();
    const wav = await core.call({ type: "synth", voiceId: this.#voiceId, text });
    if (!wav) throw new Error("Keine Audiodaten");
    return { data: wav, mime: "audio/wav" };
  }

  async check(lang: string, onProgress?: LoadProgress): Promise<CheckResult> {
    if (!lang.toLowerCase().startsWith("de")) return { ok: false, reason: "Thorsten spricht nur Deutsch." };
    if (typeof WebAssembly !== "object") return { ok: false, reason: "Dieser Browser kann die Stimme Thorsten nicht berechnen." };
    try {
      const core = await this.#start();
      await core.call({ type: "load", voiceId: this.#voiceId }, onProgress);
      // Ein Probesatz zeigt sofort, ob hier gerechnet werden darf (die Sandbox im Chat kann WebAssembly verbieten).
      await Promise.race([this.clip("Hallo."), wait(90_000).then(() => Promise.reject(new Error("Zeitüberschreitung")))]);
      return { ok: true };
    } catch (error) {
      console.warn("[Lernbegleiter] Thorsten nicht verfügbar:", error);
      return { ok: false, reason: "Die Stimme Thorsten lässt sich hier nicht laden." };
    }
  }

  override dispose(): void {
    super.dispose();
    void this.#core?.then((c) => c.dispose());
    this.#core = null;
  }
}
