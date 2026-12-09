/**
 * Merkt sich im Arbeitsspeicher, welche Player gerade offen sind. Keine Datenbank: nach einem
 * Neustart meldet sich ein noch offener Player mit seiner Szene von selbst wieder an.
 */
import { randomUUID } from "node:crypto";
import { cleanScene, insertSteps, type InsertResult, type PlayerState, type Scene, type Step } from "@lernbegleiter/player/model";

export type Command = { seq: number; at: number } & (
  | { type: "insert"; afterStepId: string; steps: Step[] }
  /** Anhalten, weil Claude gerade eine Frage beantwortet. */
  | { type: "pause_for_answer" }
  /** Anhalten, weil ein anderer Player übernommen hat. */
  | { type: "pause" }
);

type NewCommand = { type: "insert"; afterStepId: string; steps: Step[] } | { type: "pause_for_answer" } | { type: "pause" };

export interface PlayerEntry {
  id: string;
  topic: string;
  steps: Step[];
  state: PlayerState | null;
  /** Zeitpunkt der letzten Rückmeldung des Players, 0 = noch keine. */
  reportedAt: number;
  openQuestion: string | null;
  commands: Command[];
  used: number;
}

const MAX_PLAYERS = 1000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type StoreEvent = { type: "created"; entry: PlayerEntry } | { type: "command"; playerId: string; command: Command };

export class PlayerStore {
  readonly #listeners = new Set<(event: StoreEvent) => void>();

  /** Meldet neue Player und neue Befehle (für Hosts, die den Player selbst zeigen, wie die Desktop-App). */
  on(listener: (event: StoreEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(event: StoreEvent): void {
    for (const l of this.#listeners) {
      try {
        l(event);
      } catch (error) {
        console.error("[lernbegleiter] Listener fehlgeschlagen:", error);
      }
    }
  }

  readonly #players = new Map<string, PlayerEntry>();
  readonly #waiting = new Map<string, Set<() => void>>();
  /** Der zuletzt gezeigte Player je MCP-Sitzung. */
  readonly #latest = new Map<string, string>();

  create(scene: Scene, session: string): PlayerEntry {
    const entry = this.#add(randomUUID(), scene);
    const before = this.#latest.get(session);
    if (before && this.#players.has(before)) this.push(before, { type: "pause" });
    this.#latest.set(session, entry.id);
    this.#emit({ type: "created", entry });
    return entry;
  }

  #add(id: string, scene: Scene): PlayerEntry {
    this.#sweep();
    const entry: PlayerEntry = {
      id,
      topic: scene.topic,
      steps: scene.steps,
      state: null,
      reportedAt: 0,
      openQuestion: null,
      commands: [],
      used: Date.now(),
    };
    this.#players.set(id, entry);
    return entry;
  }

  #sweep(): void {
    const limit = Date.now() - MAX_AGE_MS;
    for (const [id, p] of this.#players) if (p.used < limit) this.#players.delete(id);
    while (this.#players.size >= MAX_PLAYERS) {
      const oldest = [...this.#players.values()].reduce((a, b) => (b.used < a.used ? b : a));
      this.#players.delete(oldest.id);
    }
    for (const [session, id] of this.#latest) if (!this.#players.has(id)) this.#latest.delete(session);
  }

  /** Nach einem Server-Neustart: ein offener Player bringt seine Szene mit. */
  restore(id: string, scene: unknown): PlayerEntry | null {
    const known = this.#players.get(id);
    if (known) return known;
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    const { value } = cleanScene({ topic: (scene as Scene | undefined)?.topic, steps: [] });
    // Eingeschobene Schritte zählen mit, darum hier ohne die Grenze von 20 Schritten.
    const all = insertSteps([], "", (scene as Scene | undefined)?.steps ?? []).steps;
    return all.length ? this.#add(id, { topic: value.topic, steps: all }) : null;
  }

  /**
   * Findet den gemeinten Player: über die ID oder als letzten dieser Sitzung. Bewusst nie
   * "irgendeinen": auf einem geteilten Server wäre das womöglich der eines anderen Menschen.
   */
  find(playerId: string | undefined, session: string): PlayerEntry | null {
    const id = playerId?.trim() || this.#latest.get(session);
    const entry = id ? this.#players.get(id) : undefined;
    if (!entry) return null;
    entry.used = Date.now();
    return entry;
  }

  get(id: string): PlayerEntry | undefined {
    const entry = this.#players.get(id);
    if (entry) entry.used = Date.now();
    return entry;
  }

  insert(entry: PlayerEntry, afterStepId: string, steps: unknown): InsertResult {
    const r = insertSteps(entry.steps, afterStepId, steps, entry.state?.currentStepId);
    if (!r.insertedIds.length) return r;
    const fresh = new Set(r.insertedIds);
    entry.steps = r.steps;
    entry.openQuestion = null;
    this.push(entry.id, { type: "insert", afterStepId: r.afterId ?? afterStepId, steps: r.steps.filter((s) => fresh.has(s.id)) });
    return r;
  }

  report(id: string, state: PlayerState, question?: string): void {
    const entry = this.get(id);
    if (!entry) return;
    entry.state = state;
    entry.reportedAt = Date.now();
    if (question !== undefined) entry.openQuestion = question || null;
    this.#wake(`report:${id}`);
  }

  push(id: string, command: NewCommand): number {
    const entry = this.#players.get(id);
    if (!entry) return 0;
    const seq = (entry.commands.at(-1)?.seq ?? 0) + 1;
    const full = { ...command, seq, at: Date.now() } as Command;
    entry.commands.push(full);
    this.#wake(`command:${id}`);
    this.#emit({ type: "command", playerId: id, command: full });
    return seq;
  }

  /** Befehle nach `since`. Anhalte-Befehle veralten schnell, Einschübe nie (wichtig beim Neuladen). */
  pending(id: string, since: number): Command[] {
    const now = Date.now();
    return (this.#players.get(id)?.commands ?? []).filter((c) => c.seq > since && (c.type === "insert" || now - c.at < 15_000));
  }

  lastSeq(id: string): number {
    return this.#players.get(id)?.commands.at(-1)?.seq ?? 0;
  }

  /** Wartet, bis etwas Neues für den Player da ist. */
  async waitForCommand(id: string, since: number, ms: number, signal?: AbortSignal): Promise<Command[]> {
    const ready = this.pending(id, since);
    if (ready.length || ms <= 0) return ready;
    await this.#wait(`command:${id}`, ms, signal);
    return this.pending(id, since);
  }

  /** Wartet auf die nächste Rückmeldung des Players. */
  async waitForReport(id: string, ms: number, signal?: AbortSignal): Promise<void> {
    await this.#wait(`report:${id}`, ms, signal);
  }

  #wake(key: string): void {
    const set = this.#waiting.get(key);
    this.#waiting.delete(key);
    set?.forEach((f) => f());
  }

  #wait(key: string, ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        const set = this.#waiting.get(key);
        set?.delete(done);
        if (set?.size === 0) this.#waiting.delete(key);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal?.addEventListener("abort", done);
      const set = this.#waiting.get(key) ?? new Set();
      set.add(done);
      this.#waiting.set(key, set);
    });
  }
}
