/**
 * Die Brücke zwischen Player und Host. Alles, was mit MCP zu tun hat, steht hier und nur hier.
 * Gesprochen wird mit dem Host ausschließlich über postMessage.
 */
import { App } from "@modelcontextprotocol/ext-apps";
import { elevenLabsVoice, ExplanationPlayer, PiperSpeech, WebSpeech, type AskResult, type PlayerState, type Step } from "@lernbegleiter/player";

type Command =
  | { seq: number; type: "insert"; afterStepId: string; steps: Step[] }
  | { seq: number; type: "pause_for_answer" }
  | { seq: number; type: "pause" };

const app = new App({ name: "Lernbegleiter", version: "0.1.0" }, {}, { autoResize: false });

let playerId: string | null = null;
let seq = 0;
let connected = false;
let closed = false;
let finalInput = false;

// Nur für automatische Tests setzbar.
const testVolume = (window as { __lernbegleiterVolume?: number }).__lernbegleiterVolume;

const player = new ExplanationPlayer(document.getElementById("player")!, {
  keyboard: "global",
  askHint: "Du kannst auch einfach im Chat oder per Sprache fragen.",
  voices: [
    { id: "system", label: "Systemstimme", create: () => new WebSpeech(testVolume ?? 1) },
    { id: "thorsten", label: "Thorsten", create: () => new PiperSpeech({ volume: testVolume ?? 1 }) },
    // Mit eigenem Schlüssel des Nutzers; er bleibt im Browser und geht direkt an ElevenLabs.
    elevenLabsVoice({ volume: testVolume ?? 1 }),
  ],
  onStateChange: (state) => queueReport(state),
  onAskOpen: (state) => void report(state),
  onAsk: ask,
  onWarning: (message) => {
    if (connected) void app.sendLog({ level: "warning", logger: "player", data: message }).catch(() => {});
  },
});

/** Reiner Text für Claude: wo der Player steht. */
function summary(s: PlayerState, question?: string): string {
  return [
    `Lernbegleiter-Player${playerId ? ` (playerId: ${playerId})` : ""}`,
    `Thema: ${s.topic}. Status: ${s.status}. Schritt ${s.currentStepId ?? "-"} (${s.stepIndex + 1} von ${s.stepCount}).`,
    s.say ? `Gesagt wird: ${s.say}` : "",
    s.visible.length ? `Im Bild: ${s.visible.map((v) => `${v.type} ${v.id} = ${v.text}`).join("; ")}` : "",
    question ? `Offene Frage: ${question}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------- Rückmeldung an Claude

let reportTimer: ReturnType<typeof setTimeout> | null = null;
let lastKey = "";
let lastContext = "";

function queueReport(state: PlayerState): void {
  const key = JSON.stringify([state.status, state.currentStepId, state.sentence, state.steps.length, state.waitingForAnswer]);
  if (key === lastKey) return;
  lastKey = key;
  // Anhalten sofort melden (darauf wartet get_player_state), alles andere gebündelt.
  if (reportTimer) clearTimeout(reportTimer);
  reportTimer = setTimeout(() => void report(player.getState()), state.status === "paused" ? 0 : 250);
}

async function report(state: PlayerState, question?: string): Promise<boolean> {
  if (!connected || !playerId || closed) return false;
  let ok = false;
  try {
    const r = await app.callServerTool({
      name: "report_player_state",
      arguments: { playerId, state, ...(question !== undefined ? { question } : {}) },
    });
    ok = !r.isError;
  } catch (error) {
    console.warn("[Lernbegleiter] Stand konnte nicht gemeldet werden:", error);
  }
  // Zusätzlich als Kontext für Claudes nächste Antwort, falls der Host das kann.
  const context = summary(state, question);
  if (app.getHostCapabilities()?.updateModelContext && context !== lastContext) {
    lastContext = context;
    await app.updateModelContext({ content: [{ type: "text", text: context }] }).catch(() => {});
  }
  return ok;
}

async function ask(question: string, state: PlayerState): Promise<AskResult> {
  const reported = await report(state, question);
  const fallback = "Deine Stelle ist notiert. Stell die Frage jetzt im Chat oder per Sprache.";
  if (!connected) return { ok: false, message: "Keine Verbindung zum Chat. Stell die Frage bitte direkt dort." };
  if (!app.getHostCapabilities()?.message) return { ok: reported, message: fallback };
  try {
    const r = await app.sendMessage({
      role: "user",
      content: [
        {
          type: "text",
          text:
            `${question}\n\n(Frage zur laufenden Erklärung "${state.topic}", Schritt ${state.currentStepId ?? "-"}` +
            `${playerId ? `, playerId ${playerId}` : ""}. Bitte mit insert_steps im Player beantworten.)`,
        },
      ],
    });
    return r.isError ? { ok: reported, message: fallback } : { ok: true, message: "Gefragt. Die Antwort kommt gleich hier im Player." };
  } catch {
    return { ok: reported, message: fallback };
  }
}

// ---------------------------------------------------------------- Befehle vom Server

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function apply(command: Command): void {
  if (command.seq <= seq) return;
  seq = command.seq;
  if (command.type === "insert") player.insertSteps(command.afterStepId, command.steps);
  else if (command.type === "pause_for_answer") player.pauseForAnswer();
  else player.pause();
  // Auch wenn sich nichts geändert hat, wartet der Server auf eine Antwort.
  void report(player.getState());
}

let polling = false;
async function poll(): Promise<void> {
  if (polling) return;
  polling = true;
  let errors = 0;
  let idleSince = Date.now();
  let first = true;
  while (!closed && playerId) {
    const status = player.getState().status;
    if (status === "playing") idleSince = Date.now();
    // Unsichtbare oder lange ungenutzte Player fragen seltener nach.
    const idle = Date.now() - idleSince;
    if (!first && (document.hidden || idle > 20 * 60_000)) await sleep(idle > 60 * 60_000 ? 60_000 : 5_000);
    try {
      const r = await app.callServerTool(
        {
          name: "poll_player_commands",
          arguments: { playerId, since: seq, waitMs: first ? 0 : 15_000, ...(first || errors ? { scene: player.getScene() } : {}) },
        },
        { timeout: 40_000 },
      );
      if (r.isError) throw new Error("Werkzeug meldet einen Fehler");
      const data = (r.structuredContent ?? {}) as { known?: boolean; commands?: Command[]; seq?: number };
      if (data.known === false) {
        // Server neu gestartet: beim nächsten Mal die Szene mitschicken.
        errors = Math.max(errors, 1);
        seq = 0;
        await sleep(2000);
        continue;
      }
      // Der Server zählt nach einem Neustart wieder ab 0.
      if (typeof data.seq === "number" && data.seq < seq) seq = 0;
      const wasUnknown = errors > 0 || first;
      errors = 0;
      first = false;
      for (const c of data.commands ?? []) apply(c);
      if (wasUnknown) void report(player.getState());
    } catch (error) {
      errors++;
      if (errors === 1) console.warn("[Lernbegleiter] Verbindung zum Server unterbrochen:", error);
      if (errors > 40) break;
      await sleep(Math.min(20_000, 1000 * errors));
    }
  }
  polling = false;
}

// ---------------------------------------------------------------- Host

function applyTheme(theme: unknown): void {
  if (theme === "light" || theme === "dark") {
    player.setTheme(theme);
    document.documentElement.style.colorScheme = theme;
  }
}

app.ontoolinputpartial = ({ arguments: args }) => {
  if (finalInput) return;
  const steps = Array.isArray(args?.steps) ? args.steps.length : 0;
  const topic = typeof args?.topic === "string" ? args.topic : "Erklärung";
  player.showLoading(topic, steps > 1 ? `Die Erklärung entsteht gerade: ${steps} Schritte bisher.` : "Die Erklärung entsteht gerade.");
};

app.ontoolinput = ({ arguments: args }) => {
  finalInput = true;
  player.playScene(args ?? {});
};

app.ontoolresult = (result) => {
  const id = result.structuredContent?.playerId ?? result._meta?.playerId;
  if (typeof id === "string") playerId = id;
  else {
    const t = result.content?.find((c) => c.type === "text");
    playerId = t?.type === "text" ? (/playerId: ([0-9a-f-]{36})/.exec(t.text)?.[1] ?? null) : null;
  }
  if (playerId) {
    void report(player.getState());
    void poll();
  }
};

app.ontoolcancelled = () => {
  if (!finalInput) player.showLoading("Erklärung", "Die Erklärung wurde abgebrochen.");
};

app.onhostcontextchanged = (context) => applyTheme(context.theme);

app.onteardown = async () => {
  closed = true;
  player.destroy();
  return {};
};

// Höhe selbst melden, gemessen am Player: so wächst und schrumpft das Fenster zuverlässig mit.
const box = document.getElementById("player")!;
let sentHeight = 0;
function sendHeight(): void {
  const height = Math.ceil(box.getBoundingClientRect().height);
  if (!connected || !height || height === sentHeight) return;
  sentHeight = height;
  void app.sendSizeChanged({ height }).catch(() => {});
}
new ResizeObserver(sendHeight).observe(box);

player.showLoading("Erklärung", "Die Erklärung entsteht gerade.");
app.connect().then(
  () => {
    connected = true;
    applyTheme(app.getHostContext()?.theme);
    sendHeight();
    if (playerId) {
      void report(player.getState());
      void poll();
    }
  },
  (error) => console.warn("[Lernbegleiter] Kein MCP-Host gefunden:", error),
);
