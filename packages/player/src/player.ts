/**
 * Der Player. Rein: JSON. Raus: eine animierte, gesprochene Erklärung.
 * Weiß nichts über seine Umgebung: kein MCP, kein Backend. Netzwerk nur, wenn jemand eine Stimme
 * wählt, die das braucht (Thorsten lädt einmalig sein Modell).
 */
import { layoutVisual, findRows, isBlock, type Direction, type Layout, type LayoutOptions, type Panel } from "./layout.js";
import { cleanScene, cleanSteps, computeVisual, countWords, describeElement, estimateMs, insertSteps as insertInto, splitSentences } from "./model.js";
import { Renderer } from "./renderer.js";
import { canvasExtent, describeShape, planCanvas, type CanvasFrame } from "./canvas.js";
import { CanvasRenderer } from "./canvas-renderer.js";
import { clampVolume, WebSpeech, type SpeechDriver, type Utterance } from "./speech.js";

/** Eine Stimme zur Auswahl. Die erste ist die Vorgabe und der Rückfall, wenn eine andere ausfällt. */
export interface VoiceChoice {
  id: string;
  label: string;
  create: () => SpeechDriver;
  /** Optional: ist die Stimme eingerichtet (z. B. ein API-Schlüssel vorhanden)? */
  isReady?: () => boolean;
  /** Optional: zeigt ein Einrichtungsformular in `host`. true = eingerichtet, false = abgebrochen. */
  configure?: (host: HTMLElement) => Promise<boolean>;
}
import { CSS, ICONS } from "./styles.js";
import type { PlayerState, PlayerStatus, Rate, Scene, Step, Theme, Visual } from "./types.js";

export interface AskResult {
  ok: boolean;
  /** Was dem Nutzer angezeigt wird. */
  message?: string;
}

export interface PlayerOptions {
  theme?: Theme;
  /** Sprache der Stimme, Standard "de-DE". */
  lang?: string;
  muted?: boolean;
  /** Lautstärke von 0 bis 1. Ohne Angabe die zuletzt gewählte (localStorage), sonst 1. */
  volume?: number;
  rate?: Rate;
  /** "global": Tasten gelten auf der ganzen Seite, "focus": nur, wenn der Player den Fokus hat. */
  keyboard?: "global" | "focus";
  /** Zusatzhinweis im Fragefeld. */
  askHint?: string;
  /** Der Nutzer hat "Frage stellen" gedrückt (Player steht schon). */
  onAskOpen?: (state: PlayerState) => void;
  /** Der Nutzer hat eine Frage abgeschickt. Ohne diesen Rückruf gibt es den Knopf nicht. */
  onAsk?: (question: string, state: PlayerState) => Promise<AskResult> | AskResult;
  /** Bei jeder Änderung von Schritt, Status oder Bild. */
  onStateChange?: (state: PlayerState) => void;
  onWarning?: (message: string) => void;
  /** Austauschbar für Tests oder andere Stimmen (wird ignoriert, wenn `voices` gesetzt ist). */
  speech?: SpeechDriver;
  /** Stimmen zur Auswahl; ab zwei gibt es einen Umschalter. Die erste ist die Vorgabe. */
  voices?: VoiceChoice[];
  /** Unter diesem Schlüssel merkt sich der Player die Wahl in localStorage. null: nicht merken. */
  voiceStorageKey?: string | null;
  /** Unter diesem Schlüssel merkt sich der Player die Lautstärke. null: nicht merken. */
  volumeStorageKey?: string | null;
}

const RATES: readonly Rate[] = [0.75, 1, 1.5];
const NOTE_SPACE = 38;
const STAGE_PAD = 22;
const NARROW = 560;

/** Wohin es nach eingeschobenen Schritten zurückgeht. */
interface ReturnPoint {
  /** Nach diesem (letzten eingeschobenen) Schritt. */
  after: string;
  stepId: string;
  sentence: number;
  /** true: die Antwort schloss direkt an, nur der Rest des unterbrochenen Schritts fehlt noch. */
  tail: boolean;
  /** true: die Erklärung war schon zu Ende, nach der Antwort ist sie es wieder. */
  end?: boolean;
}

type PlayStep = Step & { inserted?: boolean };

const rateText = (r: Rate) => `${String(r).replace(".", ",")}×`;

/** Derselbe Schritt (ohne die Markierung "eingeschoben")? Beide Seiten sind gleich bereinigt. */
function sameStep(a: PlayStep, b: Step): boolean {
  const { inserted: _, ...rest } = a;
  return JSON.stringify(rest) === JSON.stringify(b);
}

export class ExplanationPlayer {
  readonly element: HTMLElement;
  readonly #o: PlayerOptions;
  #speech: SpeechDriver;
  readonly #defaultSpeech: SpeechDriver;
  readonly #voices: VoiceChoice[];
  #voiceId: string;
  #voiceJob = 0;
  /** Grund, warum die Vorgabe-Stimme hier nicht spricht, sonst null. */
  #defaultSilent: string | null = null;
  readonly #fallbackShown = new Set<string>();
  readonly #root: HTMLElement;
  readonly #renderer: Renderer;
  readonly #canvas: CanvasRenderer;
  /** Zeichenfläche je Schritt (leer bei Schritten im alten Format). */
  #frames: CanvasFrame[] = [];
  /** Welcher Schritt gerade auf der Zeichenfläche steht, und ob er abgespielt (statt nur gezeigt) wurde. */
  #canvasShown: { id: string; index: number; played: boolean } | null = null;
  readonly #ui: Record<string, HTMLElement>;
  readonly #observer: ResizeObserver;
  readonly #cleanup: (() => void)[] = [];

  #topic = "";
  #steps: PlayStep[] = [];
  #index = -1;
  #status: PlayerStatus = "empty";
  #sentence = 0;
  #sentences: string[] = [];
  #rate: Rate = 1;
  #muted = false;
  #volume = 1;
  /** Grund, warum hier nicht gesprochen werden kann, sonst null. */
  #silentReason: string | null = null;
  #silentShown = false;
  #waiting = false;
  #return: ReturnPoint | null = null;
  #tailOf: string | null = null;
  #run = 0;
  #utterance: Utterance | null = null;
  #cancelWait: (() => void) | null = null;
  #askWasPlaying = false;
  /** Claude schreibt die Szene noch: es kommen weitere Schritte (appendSteps), bis endStream. */
  #streaming = false;
  /** Eine Antwort, die noch entsteht: wo sie hängt und welche Schritte schon da sind. */
  #streamInsert: { afterId: string; ids: string[] } | null = null;
  /** Am Ende der vorhandenen Schritte angekommen, der nächste ist noch nicht fertig geschrieben. */
  #starved = false;
  /** Schritt, dessen Quiz gerade gestellt ist. */
  #quizFor: string | null = null;
  /** Gegebene Antworten je Schritt (ab 1). */
  readonly #answers = new Map<string, number>();
  /** Quizfragen, die beantwortet oder übersprungen sind. */
  readonly #quizDone = new Set<string>();
  #warned = new Set<string>();
  #theme: Theme = "auto";
  #destroyed = false;

  #plan: { width: number; height: number; options: LayoutOptions; layouts: Layout[]; visuals: Visual[]; scales: number[] } | null = null;
  #planning: Promise<void> = Promise.resolve();
  #planVersion = 0;
  #emitQueued = false;

  constructor(container: HTMLElement, options: PlayerOptions = {}) {
    this.#o = options;
    this.#voices = options.voices?.length
      ? options.voices
      : [{ id: "system", label: "Systemstimme", create: () => options.speech ?? new WebSpeech() }];
    this.#defaultSpeech = this.#voices[0]!.create();
    this.#speech = this.#defaultSpeech;
    this.#voiceId = this.#voices[0]!.id;
    this.#rate = options.rate ?? 1;
    this.#muted = options.muted ?? false;
    this.#volume = clampVolume(options.volume ?? this.#storedVolume() ?? 1);
    this.#defaultSpeech.setVolume?.(this.#volume);

    this.element = document.createElement("div");
    const shadow = this.element.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("section");
    root.className = "lb";
    root.tabIndex = 0;
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Erklärung");
    root.innerHTML = `
      <div class="head"><h2 class="topic" data-ui="topic"></h2><span class="count" data-ui="count"></span></div>
      <div class="stage" data-ui="stage">
        <svg data-ui="svg" role="img" aria-label="Noch nichts im Bild"></svg>
        <svg data-ui="canvas" role="img" aria-label="Noch nichts im Bild" hidden></svg>
        <div class="note" data-ui="note"></div>
        <div class="cover" data-ui="cover"></div>
        <div class="measure" data-ui="measure" aria-hidden="true"></div>
      </div>
      <p class="caption" data-ui="caption" aria-live="polite" aria-atomic="true"></p>
      <div class="quiz" data-ui="quiz" role="group" aria-labelledby="lb-quiz-q" hidden>
        <p class="quiz-label">Kurze Frage</p>
        <p class="quiz-q" id="lb-quiz-q" data-ui="quizQuestion"></p>
        <div class="quiz-options" data-ui="quizOptions"></div>
        <p class="quiz-feedback" data-ui="quizFeedback" role="status" aria-live="polite"></p>
        <div class="row">
          <button type="button" class="primary" data-ui="quizNext" hidden>Weiter</button>
          <button type="button" class="secondary" data-ui="quizSkip">Überspringen</button>
        </div>
      </div>
      <div class="progress" data-ui="progress" role="group" aria-label="Schritte"></div>
      <div class="controls" role="group" aria-label="Steuerung">
        <button type="button" class="ctl" data-ui="prev" aria-label="Schritt zurück" title="Schritt zurück (Pfeil links)">${ICONS.prev}</button>
        <button type="button" class="ctl main" data-ui="play"></button>
        <button type="button" class="ctl" data-ui="next" aria-label="Schritt vor" title="Schritt vor (Pfeil rechts)">${ICONS.next}</button>
        <button type="button" class="ctl" data-ui="rate"></button>
        <span class="sound">
          <button type="button" class="ctl" data-ui="sound"></button>
          <input type="range" class="volume" data-ui="volume" min="0" max="100" step="5" aria-label="Lautstärke" title="Lautstärke" />
        </span>
        <select class="ctl voice" data-ui="voice" aria-label="Stimme" title="Stimme"></select>
        <button type="button" class="ctl" data-ui="voiceSetup" aria-label="Stimme einrichten" title="Stimme einrichten" hidden>${ICONS.gear}</button>
        <span class="space"></span>
        <button type="button" class="secondary ask-open" data-ui="askOpen" aria-expanded="false">Frage stellen</button>
      </div>
      <form class="ask" data-ui="ask" hidden>
        <label for="lb-question">Was möchtest du wissen?</label>
        <textarea id="lb-question" data-ui="question" maxlength="600" rows="2"></textarea>
        <p class="hint" data-ui="askHint"></p>
        <div class="row">
          <button type="submit" class="primary" data-ui="askSend">Frage senden</button>
          <button type="button" class="secondary" data-ui="askCancel">Weiter ohne Frage</button>
        </div>
      </form>
      <div class="setup" data-ui="setup" hidden></div>
      <div class="loading" data-ui="loading" role="status" hidden><span data-ui="loadingText"></span><progress data-ui="loadingBar" max="1"></progress></div>
      <div class="notice" data-ui="notice" role="status" hidden><span data-ui="noticeText"></span><button type="button" data-ui="noticeClose">Schließen</button></div>`;
    shadow.append(style, root);
    container.append(this.element);
    this.#root = root;
    this.#ui = Object.fromEntries([...root.querySelectorAll<HTMLElement>("[data-ui]")].map((el) => [el.dataset.ui!, el]));
    this.#renderer = new Renderer(this.#ui.svg as unknown as SVGSVGElement, this.#ui.measure!);
    this.#canvas = new CanvasRenderer(this.#ui.canvas as unknown as SVGSVGElement);

    this.#wire();
    this.setTheme(options.theme ?? "auto");
    void this.#checkSpeech();
    this.#paint();
    const stored = this.#storedVoice();
    if (stored && stored !== this.#voiceId && this.#voices.some((v) => v.id === stored)) void this.#chooseVoice(stored);

    let lastWidth = 0;
    this.#observer = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      if (!w || w === lastWidth) return;
      const first = lastWidth === 0;
      lastWidth = w;
      if (first) this.#renderer.metrics.clear();
      void this.#replan(false);
    });
    this.#observer.observe(this.#ui.stage!);
  }

  // ---------------------------------------------------------------- Öffentliche API

  /**
   * Lädt eine Szene und zeigt den Start-Knopf. Spielt nie von selbst los. Gibt Warnungen zurück.
   * `streaming`: Claude schreibt noch; weitere Schritte kommen mit appendSteps, das Ende mit endStream.
   */
  playScene(scene: unknown, options: { streaming?: boolean } = {}): string[] {
    const { value, warnings } = cleanScene(scene);
    this.#streaming = Boolean(options.streaming) && value.steps.length > 0;
    this.#streamInsert = null;
    this.#setStarved(false);
    this.#halt();
    this.#renderer.clear();
    this.#canvas.clear();
    this.#canvasShown = null;
    this.#frames = [];
    this.#plan = null;
    this.#warned.clear();
    this.#topic = value.topic;
    this.#steps = value.steps;
    this.#index = value.steps.length ? 0 : -1;
    this.#status = value.steps.length ? "ready" : "empty";
    this.#sentence = 0;
    this.#sentences = [];
    this.#return = null;
    this.#tailOf = null;
    this.#waiting = false;
    this.#closeAsk();
    this.#answers.clear();
    this.#quizDone.clear();
    this.#closeQuiz();
    warnings.forEach((w) => this.#warn(w));
    this.#buildMarks();
    if (value.steps.length) this.#cover("start");
    else this.#cover("message", "Diese Szene enthält keine abspielbaren Schritte.");
    this.#paint();
    void this.#replan(false);
    return warnings;
  }

  /** Zeigt eine Wartemeldung, solange die Szene noch entsteht. */
  showLoading(topic: string, message: string): void {
    if (this.#status !== "empty") return;
    this.#topic = topic;
    this.#cover("message", message);
    this.#paint();
  }

  /**
   * Schiebt Schritte hinter `afterId` ein. Läuft oder steht die Erklärung, springt der Player zur
   * Antwort und macht danach dort weiter, wo er war. Vor dem Start wird nur eingefügt.
   */
  insertSteps(afterId: string, steps: unknown, options: { streaming?: boolean } = {}): string[] {
    if (this.#index < 0) {
      this.#warn("insertSteps: Es ist keine Szene geladen.");
      return [];
    }
    const here = this.#steps[this.#index]!;
    const r = insertInto(this.#steps, afterId, steps, here.id);
    r.warnings.forEach((w) => this.#warn(w));
    if (!r.insertedIds.length) return [];
    // Eine neue Antwort beendet eine, die noch entstand (deren Schritte bleiben, wie sie sind).
    this.#streamInsert = options.streaming ? { afterId: r.afterId ?? afterId, ids: [...r.insertedIds] } : null;
    this.#setStarved(false);
    const fresh = new Set(r.insertedIds);
    const started = this.#status === "playing" || this.#status === "paused" || this.#status === "ended";
    const oldIndex = this.#index;
    const afterIndex = this.#steps.findIndex((s) => s.id === r.afterId);
    this.#steps = r.steps.map((s) => (fresh.has(s.id) ? { ...s, inserted: true } : s));
    this.#buildMarks();
    this.#closeAsk();
    this.#waiting = false;

    if (started && afterIndex <= oldIndex) {
      const ended = this.#status === "ended";
      const lastId = r.insertedIds.at(-1)!;
      if (!ended) {
        // Läuft gerade schon eine Antwort oder der Rest eines Schritts, bleibt das alte Ziel erhalten.
        const open = this.#return;
        const leftInStep = this.#sentence < this.#sentences.length;
        if (afterIndex === oldIndex) {
          if (this.#tailOf) this.#return = { after: lastId, stepId: this.#tailOf, sentence: this.#sentence, tail: true };
          else if (open && open.after === here.id) this.#return = { ...open, after: lastId };
          else if (!open && leftInStep && !here.inserted) this.#return = { after: lastId, stepId: here.id, sentence: this.#sentence, tail: true };
        } else {
          this.#return = { after: lastId, stepId: here.id, sentence: this.#sentence, tail: false };
        }
      } else this.#return = { after: lastId, stepId: here.id, sentence: 0, tail: false, end: true };
      void this.#replan(false, false).then(() => {
        if (!this.#destroyed) this.#go(this.#steps.findIndex((s) => s.id === r.insertedIds[0]), true);
      });
    } else {
      void this.#replan(true);
      if (this.#status === "paused") this.resume();
    }
    this.#paint();
    return r.insertedIds;
  }

  /** Hängt Schritte an eine Szene, die noch entsteht (nach playScene mit streaming). */
  appendSteps(steps: unknown): string[] {
    if (!this.#streaming || this.#index < 0) return [];
    return this.#append(steps);
  }

  /**
   * Die Szene ist fertig geschrieben. `final`: die endgültige Fassung (wie der Server sie bereinigt hat).
   * Stimmt sie mit dem Gespielten überein, läuft alles einfach weiter; sonst gilt die endgültige Fassung,
   * ohne dass der Player von vorn beginnt.
   */
  endStream(final?: { topic?: unknown; steps?: unknown }): void {
    const wasStreaming = this.#streaming;
    this.#streaming = false;
    if (final && this.#index >= 0) {
      if (typeof final.topic === "string" && final.topic.trim()) this.#topic = final.topic.trim();
      const { value } = cleanSteps(final.steps);
      const mine = this.#steps.filter((s) => !s.inserted);
      const same = mine.length <= value.length && mine.every((s, i) => sameStep(s, value[i]!));
      if (same) {
        if (value.length > mine.length) this.#append(value.slice(mine.length), true);
      } else if (value.length) {
        // Anders als gespielt (selten): die endgültige Fassung übernehmen, an derselben Stelle weiter.
        const currentId = this.#steps[this.#index]?.id;
        this.#steps = value;
        this.#streamInsert = null;
        this.#return = null;
        this.#tailOf = null;
        const at = value.findIndex((s) => s.id === currentId);
        this.#index = at >= 0 ? at : Math.min(this.#index, value.length - 1);
        this.#buildMarks();
        void this.#replan(false);
      }
    }
    if (wasStreaming || final) this.#feed();
    this.#paint();
  }

  /** Hängt weitere Schritte an eine Antwort, die noch entsteht (nach insertSteps mit streaming). */
  appendInsert(steps: unknown): string[] {
    const si = this.#streamInsert;
    if (!si || this.#index < 0) return [];
    const lastId = si.ids.at(-1)!;
    const here = this.#steps[this.#index]!;
    const r = insertInto(this.#steps, lastId, steps, lastId);
    r.warnings.forEach((w) => this.#warn(w));
    if (!r.insertedIds.length) return [];
    const fresh = new Set(r.insertedIds);
    this.#steps = r.steps.map((s) => (fresh.has(s.id) ? { ...s, inserted: true } : s));
    this.#index = this.#steps.findIndex((s) => s.id === here.id);
    si.ids.push(...r.insertedIds);
    // Zurück geht es erst nach dem letzten Schritt der Antwort.
    if (this.#return && this.#return.after === lastId) this.#return = { ...this.#return, after: si.ids.at(-1)! };
    this.#buildMarks();
    void this.#replan(false).then(() => this.#feed());
    this.#paint();
    return r.insertedIds;
  }

  /**
   * Die Antwort ist fertig geschrieben. `final`: die endgültige Fassung (Befehl des Servers). Passt sie
   * zum Gespielten, geht es einfach weiter; sonst ersetzt sie die vorläufigen Schritte.
   */
  endInsert(final?: { afterStepId: string; steps: unknown }): string[] {
    const si = this.#streamInsert;
    this.#streamInsert = null;
    if (!si) {
      if (final) return this.insertSteps(final.afterStepId, final.steps);
      return [];
    }
    if (final) {
      const { value } = cleanSteps(final.steps);
      const drafted = si.ids.map((id) => this.#steps.find((s) => s.id === id)).filter((s): s is PlayStep => Boolean(s));
      const same = final.afterStepId === si.afterId && drafted.length <= value.length && drafted.every((s, i) => sameStep(s, value[i]!) && s.id === value[i]!.id);
      if (same) {
        if (value.length > drafted.length) {
          this.#streamInsert = si;
          this.appendInsert(value.slice(drafted.length));
          this.#streamInsert = null;
        }
      } else {
        // Die vorläufigen Schritte weg, die endgültigen an ihre Stelle. Das Ziel danach bleibt dasselbe.
        const back = this.#return;
        const gone = new Set(si.ids);
        const currentId = this.#steps[this.#index]?.id;
        this.#steps = this.#steps.filter((s) => !gone.has(s.id));
        const at = this.#steps.findIndex((s) => s.id === (currentId && !gone.has(currentId) ? currentId : si.afterId));
        this.#index = Math.max(0, at);
        this.#return = null;
        this.#setStarved(false);
        const ids = this.insertSteps(final.afterStepId, final.steps);
        if (back && ids.length) this.#return = { ...back, after: ids.at(-1)! };
        return ids;
      }
    }
    this.#feed();
    this.#paint();
    return si.ids;
  }

  pause(): void {
    if (this.#status !== "playing") return;
    this.#halt();
    this.#canvas.pause();
    this.#status = "paused";
    this.#paint();
  }

  /** Startet oder setzt fort. Am Ende: von vorn. Der erste Aufruf muss aus einem Klick kommen. */
  resume(): void {
    // Meist aus einem Klick: jetzt darf der Browser den Ton freigeben.
    if (this.#status !== "playing") this.#speech.unlock?.();
    if (this.#status === "ready" || this.#status === "ended") {
      // Von vorn: die Quizfragen werden wieder gestellt.
      this.#return = null;
      this.#quizDone.clear();
      this.#answers.clear();
      this.#go(0, true);
    } else if (this.#status === "paused") {
      // Weiter, während ein Quiz offen ist, heißt: überspringen (oder nach der Antwort weiter).
      if (this.#quizFor) {
        this.#quizDone.add(this.#quizFor);
        this.#closeQuiz();
      }
      this.#waiting = false;
      this.#closeAsk();
      this.#status = "playing";
      const shown = this.#canvasShown;
      if (shown && shown.index === this.#index && !shown.played && this.#sentence === 0 && !this.#tailOf) {
        // Nur angezeigt, nicht abgespielt (z. B. nach Vor/Zurück in der Pause): jetzt von vorn mit Bewegung.
        this.#draw(true);
      }
      this.#canvas.resume();
      void this.#speakFrom(this.#sentence);
      this.#paint();
    }
  }

  next(): void {
    if (this.#index < 0) return;
    if (this.#index >= this.#steps.length - 1) return;
    this.#return = null;
    this.#go(this.#status === "ready" ? 0 : this.#index + 1, this.#status === "playing");
  }

  prev(): void {
    if (this.#index < 0) return;
    this.#return = null;
    this.#go(Math.max(0, this.#index - 1), this.#status === "playing");
  }

  seekTo(stepId: string): void {
    const i = this.#steps.findIndex((s) => s.id === stepId);
    if (i < 0) {
      this.#warn(`seekTo: Schritt "${stepId}" gibt es nicht.`);
      return;
    }
    this.#return = null;
    this.#go(i, this.#status === "playing");
  }

  getState(): PlayerState {
    const step = this.#steps[this.#index];
    const visual = step && this.#status !== "ready" ? computeVisual(this.#steps, this.#index) : { elements: [], highlight: [], note: "" };
    const frame = step && this.#status !== "ready" && this.#isCanvas(this.#index) ? this.#frames[this.#index] : undefined;
    return {
      status: this.#status,
      topic: this.#topic,
      currentStepId: step?.id ?? null,
      stepIndex: this.#index,
      stepCount: this.#steps.length,
      say: step?.say ?? "",
      sentence: this.#sentences[Math.min(this.#sentence, this.#sentences.length - 1)] ?? "",
      note: visual.note,
      visible: frame
        ? frame.end.map((s) => ({ id: s.id, type: s.type, text: describeShape(s) }))
        : visual.elements.map((e) => ({ id: e.id, type: e.type, text: describeElement(e) })),
      highlighted: frame ? frame.highlight : visual.highlight,
      steps: this.#steps.map((s) => ({ id: s.id, inserted: Boolean(s.inserted) })),
      muted: this.#muted,
      volume: this.#volume,
      rate: this.#rate,
      waitingForAnswer: this.#waiting,
      quiz: this.#quizState(),
    };
  }

  /** Die Szene, wie sie jetzt ist, mit allen eingeschobenen Schritten. */
  getScene(): Scene {
    return { topic: this.#topic, steps: this.#steps.map(({ inserted: _, ...s }) => s) };
  }

  /** Hält an, weil gerade eine Frage beantwortet wird. */
  pauseForAnswer(): void {
    if (this.#status !== "playing") return;
    this.pause();
    this.#waiting = true;
    this.#notice("Angehalten für deine Frage. Gleich geht es mit der Antwort weiter.", "ask");
    this.#paint();
  }

  setMuted(muted: boolean): void {
    if (this.#muted === muted) return;
    this.#muted = muted;
    // Ton wieder an, aber der Regler steht auf null: sonst hörte man trotzdem nichts.
    if (!muted && this.#volume === 0) this.setVolume(1, false);
    this.#restartSentence();
    this.#paint();
  }

  /**
   * Stellt die Lautstärke (0 bis 1). Thorsten und ElevenLabs werden sofort leiser oder lauter.
   * Die Systemstimme kann das erst beim nächsten Satz; mit `apply` wird der laufende Satz dafür neu begonnen.
   */
  setVolume(volume: number, apply = true): void {
    const v = clampVolume(volume);
    const changed = v !== this.#volume;
    this.#volume = v;
    this.#speech.setVolume?.(v);
    if (this.#speech !== this.#defaultSpeech) this.#defaultSpeech.setVolume?.(v);
    if (changed) this.#storeVolume(v);
    // Den Regler hochziehen heißt: man will etwas hören.
    if (v > 0 && this.#muted) {
      this.#muted = false;
      this.#restartSentence();
    } else if (apply && this.#appliedVolume !== v && !this.#speech.liveVolume) this.#restartSentence();
    if (apply) this.#appliedVolume = v;
    this.#paint();
  }

  /** Welche Lautstärke der gerade gesprochene Satz hat (für Stimmen, die sie nicht sofort übernehmen). */
  #appliedVolume = 1;

  setRate(rate: Rate): void {
    if (!RATES.includes(rate) || rate === this.#rate) return;
    this.#rate = rate;
    this.#canvas.setRate(rate);
    this.#restartSentence();
    this.#paint();
  }

  setTheme(theme: Theme): void {
    this.#theme = theme;
    const dark = theme === "dark" || (theme === "auto" && typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches);
    this.#root.dataset.theme = dark ? "dark" : "light";
    this.#canvas.setDark(dark);
  }

  /**
   * Die Einstellungen der aktuellen Stimme haben sich außerhalb des Players geändert (zum Beispiel in den
   * Einstellungen einer App): neu laden, oder zur Vorgabe zurück, wenn sie nicht mehr eingerichtet ist.
   */
  reloadVoice(): void {
    const choice = this.#voices.find((v) => v.id === this.#voiceId);
    if (!choice || choice === this.#voices[0] || this.#destroyed) return;
    if (choice.isReady && !choice.isReady()) return this.#fallback(`${choice.label} ist nicht mehr eingerichtet.`);
    void this.#chooseVoice(choice.id, false, true);
  }

  destroy(): void {
    this.#destroyed = true;
    this.#halt();
    this.#observer.disconnect();
    this.#cleanup.forEach((f) => f());
    if (this.#speech !== this.#defaultSpeech) this.#speech.dispose?.();
    this.#defaultSpeech.dispose?.();
    this.#renderer.clear();
    this.#canvas.destroy();
    this.element.remove();
  }

  // ---------------------------------------------------------------- Ablauf

  /** Bricht Sprechen und Warten ab, ohne den Status zu ändern. */
  #halt(): void {
    this.#run++;
    const u = this.#utterance;
    this.#utterance = null;
    u?.cancel();
    this.#cancelWait?.();
    this.#cancelWait = null;
  }

  #go(index: number, play: boolean): void {
    if (index < 0 || index >= this.#steps.length) return;
    this.#halt();
    this.#setStarved(false);
    this.#index = index;
    this.#tailOf = null;
    this.#status = play ? "playing" : "paused";
    this.#waiting = false;
    this.#closeAsk();
    this.#closeQuiz();
    this.#cover(null);
    this.#sentences = splitSentences(this.#steps[index]!.say);
    this.#sentence = 0;
    this.#draw(true);
    this.#paint();
    if (play) void this.#speakFrom(0);
  }

  #restartSentence(): void {
    if (this.#status !== "playing") return;
    this.#halt();
    void this.#speakFrom(this.#sentence);
  }

  /** Spricht ab einem Satz. Das Bild bewegt sich währenddessen, gewartet wird nur auf die Stimme. */
  async #speakFrom(from: number): Promise<void> {
    const run = ++this.#run;
    const list = this.#sentences.length ? this.#sentences : [""];
    const words = Math.max(1, countWords(list.join(" ")));
    const total = estimateMs(list.join(" "), this.#rate);
    // Die nächsten Sätze schon vorbereiten (Thorsten rechnet sie, während der aktuelle läuft).
    if (!this.#muted && !this.#silentReason) {
      const next = this.#tailOf ? [] : splitSentences(this.#steps[this.#index + 1]?.say ?? "").slice(0, 2);
      this.#speech.prepare?.([...list.slice(from), ...next].filter(Boolean), this.#o.lang ?? "de-DE");
    }
    for (let i = from; i < list.length; i++) {
      this.#sentence = i;
      if (!this.#tailOf) this.#canvas.cue(i + 1);
      this.#caption();
      this.#emit();
      const text = list[i]!;
      let spoken = false;
      if (text && !this.#muted && !this.#silentReason) {
        this.#appliedVolume = this.#volume;
        const u = this.#speech.speak(text, { lang: this.#o.lang ?? "de-DE", rate: this.#rate });
        this.#utterance = u;
        const result = await u.done;
        if (run !== this.#run) return;
        this.#utterance = null;
        if (result === "cancelled") {
          // Etwas anderes auf dem Gerät hat die Stimme übernommen: anhalten statt davonlaufen.
          this.#status = "paused";
          this.#canvas.pause();
          this.#paint();
          return;
        }
        spoken = result === "ended";
        if (!spoken && this.#speech !== this.#defaultSpeech) {
          // Die gewählte Stimme ist ausgefallen: mit der Vorgabe denselben Satz noch einmal.
          this.#fallback(this.#speech.lastError ?? `Die Stimme ${this.#voiceLabel()} ist ausgefallen.`);
          return;
        }
        if (!spoken) this.#goSilent("Der Ton ist hier gesperrt oder nicht verfügbar. Die Erklärung läuft stumm mit Untertiteln.");
      }
      if (!spoken) {
        await this.#sleep(Math.max(text ? 600 : 2000, (total * Math.max(1, countWords(text))) / words));
        if (run !== this.#run) return;
      }
    }
    this.#sentence = list.length;
    // Bewegungen, die noch laufen, zu Ende spielen lassen (Schleifen laufen einfach weiter).
    const shown = this.#canvasShown;
    if (shown && shown.index === this.#index && !this.#tailOf) {
      this.#canvas.cueAll();
      const left = this.#canvas.remaining();
      if (left > 0.05) {
        await this.#sleep(Math.min(left * 1000, 15000));
        if (run !== this.#run) return;
      }
    }
    await this.#sleep(180);
    if (run !== this.#run) return;
    const step = this.#steps[this.#index]!;
    if (step.quiz && !this.#tailOf && !this.#quizDone.has(step.id)) {
      this.#openQuiz();
      return;
    }
    this.#advance();
  }

  #advance(): void {
    const here = this.#steps[this.#index]!;
    // Die Antwort entsteht noch: auf ihren nächsten Schritt warten, bevor es zurückgeht.
    if (this.#streamInsert && here.id === this.#streamInsert.ids.at(-1) && !this.#tailOf) {
      this.#setStarved(true);
      return;
    }
    const back = this.#return;
    if (back && back.after === here.id && !this.#tailOf) {
      this.#return = null;
      if (back.end) {
        this.#index = this.#steps.length - 1;
        this.#status = "ended";
        this.#sentences = splitSentences(this.#steps[this.#index]!.say);
        this.#sentence = this.#sentences.length;
        this.#draw(true);
        this.#paint();
        return;
      }
      const origin = this.#steps.findIndex((s) => s.id === back.stepId);
      const sentences = origin >= 0 ? splitSentences(this.#steps[origin]!.say) : [];
      if (origin >= 0 && back.tail && back.sentence < sentences.length) {
        // Den unterbrochenen Satz nachholen, mit dem Bild, wie es jetzt ist.
        this.#tailOf = back.stepId;
        this.#sentences = sentences;
        this.#paint();
        void this.#speakFrom(back.sentence);
        return;
      }
      if (origin >= 0 && !back.tail) {
        this.#go(origin, true);
        if (back.sentence > 0 && back.sentence < sentences.length) {
          this.#halt();
          void this.#speakFrom(back.sentence);
        }
        return;
      }
    }
    if (this.#index >= this.#steps.length - 1) {
      if (this.#streaming) {
        // Claude schreibt den nächsten Schritt noch.
        this.#setStarved(true);
        return;
      }
      this.#status = "ended";
      this.#tailOf = null;
      this.#paint();
      return;
    }
    this.#go(this.#index + 1, true);
  }

  /** Hängt bereinigte Schritte ans Ende der Szene. */
  #append(steps: unknown, clean = false): string[] {
    const { value, warnings } = clean ? { value: steps as Step[], warnings: [] } : cleanSteps(steps, this.#steps.map((s) => s.id));
    warnings.forEach((w) => this.#warn(w));
    if (!value.length) return [];
    this.#steps = [...this.#steps, ...value];
    this.#buildMarks();
    void this.#replan(false).then(() => this.#feed());
    this.#paint();
    return value.map((s) => s.id);
  }

  /** Wartet der Player auf einen Schritt, der jetzt da ist (oder auf einen, der nicht mehr kommt)? Dann weiter. */
  #feed(): void {
    if (!this.#starved || this.#destroyed) return;
    const here = this.#steps[this.#index];
    if (!here) return;
    const stillWaiting = this.#streamInsert ? here.id === this.#streamInsert.ids.at(-1) : this.#streaming && this.#index >= this.#steps.length - 1;
    if (stillWaiting) return;
    this.#setStarved(false);
    if (this.#status === "playing") this.#advance();
    else this.#paint();
  }

  #setStarved(on: boolean): void {
    if (this.#starved === on) return;
    this.#starved = on;
    this.#loading(on ? "Claude schreibt den nächsten Schritt …" : null);
    this.#paint();
  }

  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (this.#cancelWait === done) this.#cancelWait = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.#cancelWait = done;
    });
  }

  async #checkSpeech(): Promise<void> {
    const r = await this.#defaultSpeech.check(this.#o.lang ?? "de-DE");
    if (!r.ok && !this.#destroyed) {
      this.#defaultSilent = r.reason;
      if (this.#speech !== this.#defaultSpeech) return;
      this.#silentReason = r.reason;
      if (this.#status === "playing") this.#goSilent(r.reason);
      this.#paint();
    }
  }

  // ---------------------------------------------------------------- Stimmen

  #voiceLabel(id = this.#voiceId): string {
    return this.#voices.find((v) => v.id === id)?.label ?? id;
  }

  #storedVoice(): string | null {
    const key = this.#o.voiceStorageKey === undefined ? "lernbegleiter.stimme" : this.#o.voiceStorageKey;
    if (!key || this.#voices.length < 2) return null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  #volumeKey(): string | null {
    return this.#o.volumeStorageKey === undefined ? "lernbegleiter.lautstaerke" : this.#o.volumeStorageKey;
  }

  #storedVolume(): number | null {
    const key = this.#volumeKey();
    if (!key) return null;
    try {
      const raw = localStorage.getItem(key);
      const v = raw === null ? NaN : Number(raw);
      return Number.isFinite(v) ? clampVolume(v) : null;
    } catch {
      return null;
    }
  }

  #storeVolume(v: number): void {
    const key = this.#volumeKey();
    if (!key) return;
    try {
      localStorage.setItem(key, String(v));
    } catch {
      /* gesperrt: dann eben nicht merken */
    }
  }

  #storeVoice(id: string): void {
    const key = this.#o.voiceStorageKey === undefined ? "lernbegleiter.stimme" : this.#o.voiceStorageKey;
    if (!key) return;
    try {
      localStorage.setItem(key, id);
    } catch {
      /* in manchen Sandboxen gesperrt: dann eben nicht merken */
    }
  }

  /** Wechselt die Stimme. Eine neue Stimme spricht erst, wenn sie fertig geladen ist; bis dahin die alte. */
  async #chooseVoice(id: string, reconfigure = false, reload = false): Promise<void> {
    const choice = this.#voices.find((v) => v.id === id) ?? this.#voices[0]!;
    const job = ++this.#voiceJob;
    (this.#ui.voice as HTMLSelectElement).value = choice.id;
    let force = reload;
    if (choice.configure && (reconfigure || !choice.isReady?.())) {
      const ok = await this.#configure(choice);
      if (job !== this.#voiceJob || this.#destroyed) return;
      if (!ok) {
        if (this.#voiceId === choice.id && !choice.isReady?.()) {
          // Einrichtung gelöscht: zurück zur Vorgabe.
          this.#storeVoice(this.#voices[0]!.id);
          this.#useDriver(this.#defaultSpeech, this.#voices[0]!.id);
        } else (this.#ui.voice as HTMLSelectElement).value = this.#voiceId;
        this.#paint();
        return;
      }
      force = true;
    }
    if (choice === this.#voices[0]) {
      this.#loading(null);
      this.#storeVoice(choice.id);
      this.#useDriver(this.#defaultSpeech, choice.id);
      return;
    }
    if (choice.id === this.#voiceId && !force) return;
    this.#loading(`Stimme ${choice.label} wird vorbereitet …`, null);
    const driver = choice.create();
    driver.setVolume?.(this.#volume);
    const mb = (n: number) => (n / 1_000_000).toFixed(0);
    const r = await driver.check(this.#o.lang ?? "de-DE", (loaded, total) => {
      if (job !== this.#voiceJob) return;
      const text = total
        ? `Stimme ${choice.label} wird einmalig geladen: ${mb(loaded)} von ${mb(total)} MB`
        : `Stimme ${choice.label} wird einmalig geladen: ${mb(loaded)} MB`;
      this.#loading(text, total ? loaded / total : null);
    });
    if (job !== this.#voiceJob || this.#destroyed) {
      driver.dispose?.();
      return;
    }
    this.#loading(null);
    if (r.ok) {
      this.#storeVoice(choice.id);
      this.#useDriver(driver, choice.id);
    } else {
      driver.dispose?.();
      this.#fallback(r.reason);
    }
  }

  #useDriver(driver: SpeechDriver, id: string): void {
    (this.#ui.voice as HTMLSelectElement).value = id;
    if (driver === this.#speech) return;
    const old = this.#speech;
    this.#halt();
    this.#speech = driver;
    driver.setVolume?.(this.#volume);
    this.#voiceId = id;
    if (old !== this.#defaultSpeech) old.dispose?.();
    this.#silentReason = driver === this.#defaultSpeech ? this.#defaultSilent : null;
    (this.#ui.voice as HTMLSelectElement).value = id;
    if (this.#status === "playing") void this.#speakFrom(this.#sentence);
    this.#paint();
  }

  /** Zurück zur Vorgabe-Stimme, und das einmal sagen. */
  #fallback(reason: string): void {
    this.#voiceJob++;
    this.#loading(null);
    this.#storeVoice(this.#voices[0]!.id);
    if (!this.#fallbackShown.has(reason)) {
      this.#fallbackShown.add(reason);
      this.#notice(`${reason} Es spricht jetzt die ${this.#voiceLabel(this.#voices[0]!.id)}.`, "sound");
    }
    this.#useDriver(this.#defaultSpeech, this.#voices[0]!.id);
  }

  /** Zeigt das Einrichtungsformular einer Stimme unter der Steuerung. */
  async #configure(choice: VoiceChoice): Promise<boolean> {
    const panel = this.#ui.setup!;
    panel.hidden = false;
    let ok = false;
    try {
      ok = await choice.configure!(panel);
    } catch (error) {
      console.warn("[Lernbegleiter] Einrichtung fehlgeschlagen:", error);
    }
    panel.hidden = true;
    panel.replaceChildren();
    this.#root.focus({ preventScroll: true });
    return ok;
  }

  #loading(text: string | null, share: number | null = null): void {
    const box = this.#ui.loading!;
    box.hidden = text === null;
    this.#ui.loadingText!.textContent = text ?? "";
    const bar = this.#ui.loadingBar as HTMLProgressElement;
    if (share === null) bar.removeAttribute("value");
    else bar.value = Math.min(1, Math.max(0, share));
    bar.setAttribute("aria-label", text ?? "");
  }

  #goSilent(reason: string): void {
    this.#silentReason = reason;
    if (!this.#silentShown) {
      this.#silentShown = true;
      this.#notice(reason, "sound");
    }
    this.#paint();
  }

  // ---------------------------------------------------------------- Bild

  /** Rechnet alle Schritte einmal durch, damit Bühne und Maßstab ruhig bleiben. */
  #replan(animate: boolean, draw = true): Promise<void> {
    const version = ++this.#planVersion;
    const job = this.#planning.then(async () => {
      if (version !== this.#planVersion || this.#destroyed || !this.#steps.length) return;
      const width = Math.round(this.#ui.stage!.clientWidth);
      if (!width) return;
      const steps = this.#steps;
      const frames = planCanvas(steps, (m) => this.#warn(m));
      this.#frames = frames;
      const visuals = steps.map((_, i) => computeVisual(steps, i, this.#isCanvas(i) ? () => {} : (m) => this.#warn(m)));
      const narrow = width < NARROW;
      const rows = findRows(steps);
      const room = width - 2 * STAGE_PAD;
      const maxH = narrow ? 600 : 460;
      const classic = steps.map((_, i) => !this.#isCanvas(i));
      // Zeichenfläche: ein fester Ausschnitt für alle Schritte, damit nichts springt.
      let canvasHeight = 0;
      if (classic.some((c) => !c)) {
        const extent = canvasExtent(frames.filter((_, i) => !classic[i]));
        this.#canvas.setView(extent);
        canvasHeight = Math.min(narrow ? 520 : 580, ((width - 16) * extent.h) / extent.w);
      }
      if (!classic.some(Boolean)) {
        const height = Math.round(Math.max(narrow ? 200 : 240, canvasHeight + NOTE_SPACE - 12));
        this.#plan = { width, height, options: { direction: "RIGHT", panel: "below", narrow, rows }, layouts: [], visuals, scales: [] };
        this.#ui.stage!.style.height = `${height}px`;
        this.#reserveCaption(width);
        if (draw) this.#draw(animate, false);
        return;
      }

      const tries: { options: LayoutOptions; layouts: Layout[]; fit: number; min: number }[] = [];
      const attempt = async (direction: Direction, panel: Panel) => {
        const options: LayoutOptions = { direction, panel, narrow, rows };
        const layouts: Layout[] = [];
        for (const [i, v] of visuals.entries()) layouts.push(classic[i] ? await layoutVisual(v, options, this.#renderer.metrics) : { width: 1, height: 1 } as Layout);
        const fits = layouts.filter((_, i) => classic[i]).map((l) => Math.min(1, room / Math.max(1, l.width), maxH / Math.max(1, l.height)));
        tries.push({ options, layouts, min: Math.min(...fits), fit: fits.reduce((a, b) => a + b, 0) / fits.length });
      };
      await attempt("RIGHT", "below");
      const loose = visuals.some((v) => v.elements.some(isBlock));
      if (tries[0]!.min < 0.95 && loose) await attempt("RIGHT", "right");
      // Von links nach rechts ist der Normalfall; nach unten nur, wenn es sonst unlesbar klein würde.
      if (Math.max(...tries.map((t) => t.min)) < 0.78) {
        await attempt("DOWN", "below");
        if (loose && !narrow) await attempt("DOWN", "right");
      }
      if (version !== this.#planVersion || this.#destroyed) return;
      const best = tries.reduce((a, b) => (b.min > a.min * 1.06 ? b : a));

      const fits = best.layouts.map((l) => Math.min(1.12, room / Math.max(1, l.width), maxH / Math.max(1, l.height)));
      const min = Math.min(...fits.filter((_, i) => classic[i]));
      // Ein gemeinsamer Maßstab, solange er gut lesbar ist. Sonst darf jeder Schritt seinen eigenen haben.
      const scales = fits.map((f) => (min >= 0.8 ? min : f));
      const tallest = Math.max(...best.layouts.map((l, i) => (classic[i] ? l.height * scales[i]! : 0)));
      const height = Math.round(Math.max(narrow ? 230 : 260, tallest + STAGE_PAD * 2 + NOTE_SPACE - 8, canvasHeight + NOTE_SPACE - 12));
      this.#plan = { width, height, options: best.options, layouts: best.layouts, visuals, scales };
      this.#ui.stage!.style.height = `${height}px`;
      this.#reserveCaption(width);
      if (draw) this.#draw(animate, false);
    });
    this.#planning = job.catch((error) => console.warn("[Lernbegleiter] Planung fehlgeschlagen:", error));
    return this.#planning;
  }

  /** Ist dieser Schritt einer auf der Zeichenfläche (draw/animate) statt im alten Format? */
  #isCanvas(index: number): boolean {
    const f = this.#frames[index];
    return Boolean(f && (f.start.length || f.end.length));
  }

  /** Zeichnet den aktuellen Schritt. `fresh`: neu beginnen, auch wenn er schon zu sehen ist. */
  #draw(animate: boolean, fresh = true): void {
    const plan = this.#plan;
    if (!plan || this.#status === "ready" || this.#status === "empty") return;
    if (this.#isCanvas(this.#index)) {
      this.#drawCanvas(plan.height, fresh);
      return;
    }
    if (this.#canvasShown || !this.#ui.canvas!.hasAttribute("hidden")) {
      this.#canvas.clear();
      this.#canvasShown = null;
      this.#ui.canvas!.toggleAttribute("hidden", true);
      this.#ui.svg!.toggleAttribute("hidden", false);
    }
    const visual = plan.visuals[this.#index];
    const layout = plan.layouts[this.#index];
    if (!visual || !layout) return;
    this.#renderer.prepare(visual, layout);
    this.#renderer.render(visual, layout, { width: plan.width, height: plan.height - NOTE_SPACE + 12, scale: plan.scales[this.#index]!, narrow: plan.options.narrow }, animate);
    const s = this.#ui.svg as unknown as SVGSVGElement;
    s.style.height = `${plan.height - NOTE_SPACE + 12}px`;
    s.setAttribute("aria-label", visual.elements.length ? `Im Bild: ${visual.elements.map(describeElement).join("; ")}` : "Noch nichts im Bild");
  }

  #drawCanvas(height: number, fresh: boolean): void {
    const step = this.#steps[this.#index]!;
    const frame = this.#frames[this.#index]!;
    const svgEl = this.#ui.canvas as unknown as SVGSVGElement;
    if (!this.#ui.svg!.hasAttribute("hidden")) {
      this.#renderer.clear();
      this.#ui.svg!.toggleAttribute("hidden", true);
    }
    this.#ui.canvas!.toggleAttribute("hidden", false);
    svgEl.style.height = `${height - NOTE_SPACE + 12}px`;
    const shown = this.#canvasShown;
    if (!fresh && shown && shown.id === step.id && shown.index === this.#index) return;
    // Läuft die Erklärung, wird abgespielt; sonst steht sofort das fertige Bild da.
    const play = this.#status === "playing";
    this.#canvas.setRate(this.#rate);
    this.#canvas.show(frame, play);
    if (play) this.#canvas.cue(this.#sentence + 1);
    else this.#canvas.pause();
    this.#canvasShown = { id: step.id, index: this.#index, played: play };
    const names = frame.end.filter((s) => s.type !== "group" && !(s.type === "axes" && s.hidden)).map(describeShape);
    svgEl.setAttribute("aria-label", names.length ? `Im Bild: ${names.slice(0, 40).join("; ")}` : "Noch nichts im Bild");
  }

  /** Platz für den längsten Text freihalten, damit die Knöpfe nicht hüpfen. */
  #reserveCaption(width: number): void {
    const probe = this.#ui.caption!.cloneNode() as HTMLElement;
    probe.removeAttribute("aria-live");
    probe.removeAttribute("data-ui");
    probe.style.cssText = `position:absolute;visibility:hidden;min-height:0;left:0;top:0;width:${width - 4}px`;
    this.#root.append(probe);
    let most = 48;
    for (const s of this.#steps) {
      probe.textContent = s.say;
      most = Math.max(most, probe.offsetHeight);
    }
    probe.remove();
    this.#ui.caption!.style.minHeight = `${Math.min(most, 168)}px`;
  }

  // ---------------------------------------------------------------- Oberfläche

  #wire(): void {
    const u = this.#ui;
    const click = (el: HTMLElement, f: () => void) =>
      el.addEventListener("click", (e) => {
        f();
        // Nach Mausklicks gehört die Leertaste wieder dem Player, nicht dem Knopf.
        if (e.detail > 0 && u.ask!.hidden) this.#root.focus({ preventScroll: true });
      });
    click(u.prev!, () => this.prev());
    click(u.next!, () => this.next());
    click(u.play!, () => this.#toggle());
    click(u.rate!, () => this.setRate(RATES[(RATES.indexOf(this.#rate) + 1) % RATES.length]!));
    click(u.sound!, () => this.setMuted(!this.#muted));
    const slider = u.volume as HTMLInputElement;
    // Beim Ziehen sofort hören (wo die Stimme das kann), beim Loslassen auch die Systemstimme anpassen.
    slider.addEventListener("input", () => this.setVolume(Number(slider.value) / 100, false));
    slider.addEventListener("change", () => this.setVolume(Number(slider.value) / 100, true));
    click(u.noticeClose!, () => this.#notice(null));
    const voice = u.voice as HTMLSelectElement;
    voice.replaceChildren(...this.#voices.map((v) => new Option(v.label, v.id)));
    voice.hidden = this.#voices.length < 2;
    voice.addEventListener("change", () => void this.#chooseVoice(voice.value));
    click(u.voiceSetup!, () => {
      if (u.setup!.hidden) void this.#chooseVoice(voice.value, true);
    });
    click(u.quizNext!, () => this.resume());
    click(u.quizSkip!, () => this.resume());
    u.askOpen!.hidden = !this.#o.onAsk;
    click(u.askOpen!, () => (u.ask!.hidden ? this.#openAsk() : this.#cancelAsk()));
    click(u.askCancel!, () => this.#cancelAsk());
    u.askHint!.textContent = this.#o.askHint ?? "";
    u.askHint!.hidden = !this.#o.askHint;
    u.ask!.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.#sendAsk();
    });
    u.question!.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void this.#sendAsk();
      } else if (e.key === "Escape") this.#cancelAsk();
    });

    const target: EventTarget = this.#o.keyboard === "global" ? window : this.#root;
    const onKey = (event: Event) => {
      const e = event as KeyboardEvent;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || this.#status === "empty") return;
      const at = e.composedPath()[0] as HTMLElement | undefined;
      const tag = at?.tagName ?? "";
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || at?.isContentEditable) return;
      const quizKey = this.#quizFor && !this.#answers.has(this.#quizFor) ? "1234abcd".indexOf(e.key.toLowerCase()) : -1;
      if (quizKey >= 0) {
        const buttons = [...this.#ui.quizOptions!.children] as HTMLButtonElement[];
        buttons[quizKey % 4]?.click();
      } else if (e.key === " " || e.key === "Spacebar") {
        if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return; // der Knopf selbst ist gemeint
        this.#toggle();
      } else if (e.key === "ArrowRight") this.next();
      else if (e.key === "ArrowLeft") this.prev();
      else return;
      e.preventDefault();
    };
    target.addEventListener("keydown", onKey);
    this.#cleanup.push(() => target.removeEventListener("keydown", onKey));

    const leave = () => this.#halt();
    window.addEventListener("pagehide", leave);
    this.#cleanup.push(() => window.removeEventListener("pagehide", leave));

    if (typeof matchMedia === "function") {
      const mq = matchMedia("(prefers-color-scheme: dark)");
      const onScheme = () => this.setTheme(this.#theme);
      mq.addEventListener("change", onScheme);
      this.#cleanup.push(() => mq.removeEventListener("change", onScheme));
    }
  }

  #toggle(): void {
    if (this.#status === "playing") this.pause();
    else this.resume();
  }

  #openAsk(): void {
    if (this.#index < 0) return;
    this.#askWasPlaying = this.#status === "playing";
    this.pause();
    if (this.#status === "ready") this.#go(0, false);
    this.#waiting = true;
    this.#ui.ask!.hidden = false;
    this.#ui.askOpen!.setAttribute("aria-expanded", "true");
    this.#paint();
    this.#ui.question!.focus();
    this.#o.onAskOpen?.(this.getState());
  }

  #closeAsk(): void {
    this.#ui.ask!.hidden = true;
    this.#ui.askOpen!.setAttribute("aria-expanded", "false");
    (this.#ui.question as HTMLTextAreaElement).value = "";
    (this.#ui.askSend as HTMLButtonElement).disabled = false;
    if (this.#ui.notice!.dataset.kind === "ask") this.#notice(null);
  }

  #cancelAsk(): void {
    const go = this.#askWasPlaying;
    this.#closeAsk();
    this.#waiting = false;
    this.#root.focus({ preventScroll: true });
    if (go) this.resume();
    else this.#paint();
  }

  async #sendAsk(): Promise<void> {
    const field = this.#ui.question as HTMLTextAreaElement;
    const send = this.#ui.askSend as HTMLButtonElement;
    const question = field.value.trim();
    if (!question) {
      field.focus();
      return;
    }
    if (send.disabled) return;
    send.disabled = true;
    const stepCount = this.#steps.length;
    let r: AskResult;
    try {
      r = await this.#o.onAsk!(question, this.getState());
    } catch (error) {
      console.warn("[Lernbegleiter] Frage konnte nicht gesendet werden:", error);
      r = { ok: false, message: "Die Frage konnte nicht gesendet werden. Stell sie bitte direkt im Chat." };
    }
    send.disabled = false;
    if (this.#steps.length !== stepCount) return; // die Antwort ist schon da
    if (r.ok) {
      this.#closeAsk();
      this.#waiting = true;
      this.#root.focus({ preventScroll: true });
    }
    if (r.message) this.#notice(r.message, "ask");
    this.#paint();
  }

  // ---------------------------------------------------------------- Quiz

  #quizState(): PlayerState["quiz"] {
    const step = this.#quizFor ? this.#steps.find((s) => s.id === this.#quizFor) : undefined;
    if (!step?.quiz) return null;
    return { stepId: step.id, question: step.quiz.question, options: step.quiz.options, answer: step.quiz.answer, chosen: this.#answers.get(step.id) ?? null };
  }

  /** Stellt das Quiz des aktuellen Schritts und wartet auf eine Antwort. */
  #openQuiz(): void {
    const step = this.#steps[this.#index]!;
    const quiz = step.quiz!;
    const u = this.#ui;
    this.#quizFor = step.id;
    this.#status = "paused";
    u.quizQuestion!.textContent = quiz.question;
    u.quizFeedback!.textContent = "";
    u.quizFeedback!.className = "quiz-feedback";
    u.quizNext!.hidden = true;
    u.quizSkip!.hidden = false;
    u.quizSkip!.textContent = "Überspringen";
    u.quizOptions!.replaceChildren(
      ...quiz.options.map((text, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "quiz-option";
        const key = document.createElement("span");
        key.className = "key";
        key.textContent = "ABCD"[i]!;
        key.setAttribute("aria-hidden", "true");
        const label = document.createElement("span");
        label.textContent = text;
        b.append(key, label);
        b.addEventListener("click", () => void this.#answerQuiz(i + 1));
        return b;
      }),
    );
    u.quiz!.hidden = false;
    this.#paint();
    // Nur in den Player holen, wenn er ohnehin den Fokus hat: sonst springt die Seite.
    const active = (this.#root.getRootNode() as ShadowRoot | Document).activeElement;
    if (active && this.#root.contains(active)) (u.quizOptions!.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
  }

  async #answerQuiz(choice: number): Promise<void> {
    const id = this.#quizFor;
    const step = id ? this.#steps.find((s) => s.id === id) : undefined;
    if (!id || !step?.quiz || this.#answers.has(id)) return;
    const quiz = step.quiz;
    const u = this.#ui;
    this.#answers.set(id, choice);
    this.#quizDone.add(id);
    const right = choice === quiz.answer;
    [...u.quizOptions!.children].forEach((b, i) => {
      const button = b as HTMLButtonElement;
      button.disabled = true;
      button.classList.toggle("right", i + 1 === quiz.answer);
      button.classList.toggle("wrong", i + 1 === choice && !right);
      if (i + 1 === choice) button.setAttribute("aria-label", `${quiz.options[i]} (deine Antwort, ${right ? "richtig" : "falsch"})`);
      else if (i + 1 === quiz.answer) button.setAttribute("aria-label", `${quiz.options[i]} (richtig)`);
    });
    const correct = quiz.options[quiz.answer - 1]!;
    u.quizFeedback!.className = `quiz-feedback ${right ? "right" : "wrong"}`;
    u.quizFeedback!.textContent = right ? `Richtig!${quiz.explain ? ` ${quiz.explain}` : ""}` : `Nicht ganz. Richtig ist „${correct}“.${quiz.explain ? ` ${quiz.explain}` : ""}`;
    u.quizNext!.hidden = false;
    u.quizSkip!.hidden = true;
    this.#emit();
    if (!right && this.#o.onAsk) {
      // Claude erklärt den Denkfehler und schiebt die Erklärung direkt hinter diesen Schritt ein.
      u.quizNext!.textContent = "Weiter ohne Erklärung";
      u.quizFeedback!.textContent += " Die Erklärung kommt gleich.";
      const question =
        `Quiz: Bei der Frage „${quiz.question}“ habe ich „${quiz.options[choice - 1]}“ gewählt, richtig ist „${correct}“. ` +
        `Erklär mir bitte kurz, warum meine Antwort nicht stimmt (insert_steps nach Schritt "${id}").`;
      const stepCount = this.#steps.length;
      this.#waiting = true;
      let r: AskResult;
      try {
        r = await this.#o.onAsk(question, this.getState());
      } catch (error) {
        console.warn("[Lernbegleiter] Quiz-Rückfrage konnte nicht gesendet werden:", error);
        r = { ok: false };
      }
      if (this.#steps.length !== stepCount || this.#quizFor !== id) return; // die Erklärung läuft schon
      if (!r.ok) {
        this.#waiting = false;
        u.quizFeedback!.textContent = u.quizFeedback!.textContent!.replace(" Die Erklärung kommt gleich.", "");
        u.quizNext!.textContent = "Weiter";
        if (r.message) this.#notice(r.message, "ask");
      }
      this.#paint();
    } else {
      u.quizNext!.textContent = "Weiter";
      (u.quizNext as HTMLButtonElement).focus({ preventScroll: true });
    }
  }

  #closeQuiz(): void {
    this.#quizFor = null;
    const q = this.#ui.quiz;
    if (q) q.hidden = true;
  }

  #cover(kind: "start" | "message" | null, text = ""): void {
    const c = this.#ui.cover!;
    c.hidden = kind === null;
    if (kind === null) return;
    c.replaceChildren();
    if (kind === "start") {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "primary big";
      b.innerHTML = `${ICONS.play}<span>Erklärung starten</span>`;
      b.addEventListener("click", () => {
        this.resume();
        this.#root.focus({ preventScroll: true });
      });
      c.append(b);
    } else {
      const p = document.createElement("p");
      p.textContent = text;
      c.append(p);
    }
  }

  #notice(text: string | null, kind = ""): void {
    this.#ui.notice!.hidden = !text;
    this.#ui.notice!.dataset.kind = kind;
    this.#ui.noticeText!.textContent = text ?? "";
  }

  #buildMarks(): void {
    const p = this.#ui.progress!;
    p.replaceChildren(
      ...this.#steps.map((s, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mark";
        if (s.inserted) b.classList.add("inserted");
        const name = `Schritt ${i + 1} von ${this.#steps.length}${s.inserted ? ", Antwort auf eine Frage" : ""}`;
        b.setAttribute("aria-label", name);
        b.title = name;
        b.append(document.createElement("i"));
        b.addEventListener("click", (e) => {
          this.seekTo(s.id);
          if (e.detail > 0) this.#root.focus({ preventScroll: true });
        });
        return b;
      }),
    );
    p.hidden = this.#steps.length === 0;
  }

  #caption(): void {
    const c = this.#ui.caption!;
    if (this.#status === "ready" || this.#status === "empty") {
      c.replaceChildren();
      return;
    }
    const list = this.#sentences;
    const nodes = list.flatMap((s, i) => {
      const span = document.createElement("span");
      span.textContent = s;
      if (i === this.#sentence || list.length === 1 || this.#status === "ended") span.className = "now";
      return i ? [" ", span] : [span];
    });
    // Nur bei neuem Text neu aufbauen, sonst liest ein Screenreader alles mehrfach vor.
    const key = list.join(" ");
    if (c.dataset.key === key && c.children.length === list.length) {
      [...c.children].forEach((el, i) => el.classList.toggle("now", i === this.#sentence || list.length === 1 || this.#status === "ended"));
    } else {
      c.dataset.key = key;
      c.replaceChildren(...nodes);
    }
  }

  #paint(): void {
    const u = this.#ui;
    const none = this.#index < 0;
    u.topic!.textContent = this.#topic;
    u.count!.textContent = none ? "" : this.#status === "ready" ? `${this.#steps.length} Schritte` : `Schritt ${this.#index + 1} von ${this.#steps.length}`;
    const playing = this.#status === "playing";
    const label = playing ? "Anhalten" : this.#status === "ready" ? "Erklärung starten" : this.#status === "ended" ? "Noch einmal von vorn" : "Weiter";
    if (u.play!.getAttribute("aria-label") !== label) {
      u.play!.innerHTML = playing ? ICONS.pause : ICONS.play;
      u.play!.setAttribute("aria-label", label);
      u.play!.title = `${label} (Leertaste)`;
    }
    const picked = this.#voices.find((v) => v.id === (u.voice as HTMLSelectElement).value);
    u.voiceSetup!.hidden = !(picked?.configure && picked.isReady?.() && u.setup!.hidden);
    u.rate!.textContent = rateText(this.#rate);
    u.rate!.setAttribute("aria-label", `Tempo ${rateText(this.#rate)}, ändern`);
    u.rate!.title = "Tempo ändern";
    const silent = this.#muted || this.#silentReason !== null || this.#volume === 0;
    u.sound!.innerHTML = silent ? ICONS.muted : ICONS.sound;
    const slider = u.volume as HTMLInputElement;
    const percent = Math.round((this.#muted ? 0 : this.#volume) * 100);
    slider.value = String(percent);
    slider.setAttribute("aria-valuetext", `${percent} Prozent`);
    slider.style.setProperty("--fill", `${percent}%`);
    slider.disabled = this.#silentReason !== null;
    u.sound!.setAttribute("aria-label", this.#silentReason ? "Ton nicht verfügbar" : this.#muted ? "Ton einschalten" : "Ton ausschalten");
    u.sound!.title = this.#silentReason ?? (this.#muted ? "Ton einschalten" : "Ton ausschalten");
    u.sound!.setAttribute("aria-pressed", String(!silent));
    (u.sound as HTMLButtonElement).disabled = this.#silentReason !== null;
    for (const b of [u.play, u.rate, u.askOpen]) (b as HTMLButtonElement).disabled = none;
    (u.prev as HTMLButtonElement).disabled = none || (this.#index === 0 && this.#status !== "playing" && this.#sentence === 0);
    (u.next as HTMLButtonElement).disabled = none || this.#index >= this.#steps.length - 1;
    [...u.progress!.children].forEach((m, i) => {
      const now = i === this.#index && this.#status !== "ready";
      m.classList.toggle("current", now);
      m.classList.toggle("done", this.#status !== "ready" && i < this.#index);
      if (now) m.setAttribute("aria-current", "step");
      else m.removeAttribute("aria-current");
    });
    const note = this.#status === "ready" || none ? "" : (this.#steps[this.#index]!.note ?? "");
    if (note) u.note!.textContent = note;
    u.note!.classList.toggle("on", Boolean(note));
    if (playing && u.notice!.dataset.kind === "ask") this.#notice(null);
    if (playing && this.#silentReason && !this.#silentShown) {
      this.#silentShown = true;
      this.#notice(this.#silentReason, "sound");
    }
    this.#caption();
    this.#emit();
  }

  #emit(): void {
    if (!this.#o.onStateChange || this.#emitQueued) return;
    this.#emitQueued = true;
    queueMicrotask(() => {
      this.#emitQueued = false;
      if (!this.#destroyed) this.#o.onStateChange?.(this.getState());
    });
  }

  #warn(message: string): void {
    if (this.#warned.has(message)) return;
    this.#warned.add(message);
    console.warn(`[Lernbegleiter] ${message}`);
    this.#o.onWarning?.(message);
  }
}
