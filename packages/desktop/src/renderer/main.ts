/**
 * Das Fenster: Chat mit Claude links, Player rechts. Dasselbe Fenster für die Desktop-App und die
 * Web-Version; in der Desktop-App kommt die Brücke aus preload.ts, im Browser aus web-api.ts.
 */
import { elevenLabsVoice, ExplanationPlayer, PiperSpeech, WebSpeech, type PlayerState } from "@lernbegleiter/player";
import { EXAMPLES } from "@lernbegleiter/player/examples";
import { createWebApi } from "./web-api.js";
import { setupSettings } from "./settings.js";
import type { ChatEvent, ChatItem, ChatSummary, DesktopApi, PlayerCommand, ProblemKind, SavedChat, ShowScene } from "../shared.js";

const api = (window as unknown as { lernbegleiter?: DesktopApi }).lernbegleiter ?? createWebApi();
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const messages = $("messages");
const input = $<HTMLTextAreaElement>("input");

let playerId: string | null = null;
let busy = false;

// Einstellungen: Verbindungen (Claude Code) und Stimme (ElevenLabs). Vor dem Player, weil der Player
// beim Start schon die Einrichtung von ElevenLabs anfragen kann.
let reloadVoice = () => {};
const settings = setupSettings(api, { onVoiceChange: () => reloadVoice() });
$("settingsButton").addEventListener("click", () => void settings.open());

// Eingerichtet wird ElevenLabs in den Einstellungen; Stimmenwahl und Zahnrad im Player führen dorthin.
const eleven = elevenLabsVoice({
  configure: async (host) => {
    host.textContent = "ElevenLabs richtest du in den Einstellungen ein (Tab „Stimme“) …";
    await settings.open("voice");
    return eleven.isReady?.() ?? false;
  },
});

// ---------------------------------------------------------------- Player

const player = new ExplanationPlayer($("player"), {
  keyboard: "global",
  askHint: "Du kannst auch einfach links im Chat fragen.",
  // Die Lautstärke stellt der Player selbst ein (Regler neben dem Lautsprecher) und merkt sie sich.
  // In Tests ist alles stumm und nichts wird gemerkt.
  ...(api.muted ? { volume: 0, volumeStorageKey: null } : {}),
  voices: [
    { id: "system", label: "Systemstimme", create: () => new WebSpeech() },
    { id: "thorsten", label: "Thorsten", create: () => new PiperSpeech() },
    eleven,
  ],
  onStateChange: (state) => queueReport(state),
  onAskOpen: (state) => report(state),
  onAsk: async (question, state) => {
    report(state, question);
    await ask(question, state);
    return { ok: true, message: "Claude antwortet gleich hier im Player." };
  },
});
$("player").hidden = true;
reloadVoice = () => player.reloadVoice();

let lastKey = "";
let timer: ReturnType<typeof setTimeout> | undefined;
function queueReport(state: PlayerState): void {
  const key = JSON.stringify([state.status, state.currentStepId, state.sentence, state.steps.length, state.waitingForAnswer]);
  if (key === lastKey) return;
  lastKey = key;
  clearTimeout(timer);
  timer = setTimeout(() => report(player.getState()), state.status === "paused" ? 0 : 200);
}
function report(state: PlayerState, question?: string): void {
  if (playerId) api.report(playerId, state, question);
}

/**
 * Zeigt eine Erklärung. `linked`: Claude kann zu ihr Antworten einschieben (sie ist beim Server
 * angemeldet). `autoplay`: gleich losspielen statt den Start-Knopf zu zeigen.
 */
function show(scene: ShowScene, linked = true, autoplay = linked): void {
  playerId = linked && scene.playerId ? scene.playerId : null;
  $("welcome").hidden = true;
  $("player").hidden = false;
  player.playScene({ topic: scene.topic, steps: scene.steps });
  if (autoplay) player.resume();
}

/** Eine gespeicherte Erklärung wieder anmelden (nach einem Neustart kennt der Server sie nicht mehr). */
async function showSaved(scene: ShowScene, autoplay: boolean): Promise<void> {
  const linked = scene.playerId ? await api.restoreScene(scene.playerId, { topic: scene.topic, steps: scene.steps }).catch(() => false) : false;
  show(scene, linked, autoplay);
}

function sceneNote(scene: ShowScene, saved: boolean): void {
  const item = note(`Erklärung: ${scene.topic}`, "scene");
  const again = document.createElement("button");
  again.type = "button";
  again.className = "link";
  again.textContent = "noch einmal ansehen";
  again.addEventListener("click", () => (saved ? void showSaved(scene, true) : show(scene)));
  item.append(" ", again);
}

api.onShow((scene) => {
  show(scene);
  sceneNote(scene, false);
});

api.onCommand((id: string, command: PlayerCommand) => {
  if (id !== playerId) return;
  if (command.type === "insert") player.insertSteps(command.afterStepId, command.steps);
  else if (command.type === "pause_for_answer") player.pauseForAnswer();
  else player.pause();
  report(player.getState());
});

/** Hängt einer Frage an, wo der Player gerade steht. So muss Claude nicht erst nachsehen. */
function context(state: PlayerState): string {
  if (!playerId || state.status === "empty" || state.status === "ready") return "";
  const where = state.status === "ended" ? "am Ende" : `bei Schritt ${state.currentStepId} (${state.stepIndex + 1} von ${state.stepCount})`;
  return [
    "[Player-Stand]",
    `playerId: ${playerId}`,
    `Thema: ${state.topic}`,
    `Angehalten ${where}.${state.sentence ? ` Gerade gesagt: "${state.sentence}"` : ""}`,
    `Im Bild: ${state.visible.map((v) => `${v.type} "${v.id}" = ${v.text}`).join("; ") || "nichts"}`,
    `Bezieht sich die Frage darauf, antworte mit insert_steps hinter "${state.currentStepId}".`,
    "[/Player-Stand]",
    "",
  ].join("\n");
}

async function ask(text: string, state = player.getState()): Promise<void> {
  if (state.status === "playing") player.pauseForAnswer();
  const prefix = context(player.getState());
  bubble("user", text);
  await api.send(prefix + text, text);
}

// ---------------------------------------------------------------- Chat

function item(kind: string, smooth = true): HTMLLIElement {
  const li = document.createElement("li");
  li.className = kind;
  messages.append(li);
  li.scrollIntoView({ block: "end", behavior: smooth ? "smooth" : "instant" });
  return li;
}

function bubble(kind: "user" | "assistant", text: string): HTMLLIElement {
  const li = item(kind);
  li.textContent = text;
  return li;
}

function note(text: string, kind = "note"): HTMLLIElement {
  const li = item(kind);
  li.textContent = text;
  return li;
}

const HELP: Record<ProblemKind, { title: string; body: string; link?: [string, string]; settings?: string }> = {
  missing: {
    title: "Claude Code fehlt",
    body: "Der Lernbegleiter nutzt Claude Code mit deinem Claude-Abo. Unter Einstellungen > Verbindungen kannst du es installieren oder zeigen, wo es liegt.",
    settings: "Claude Code einrichten",
  },
  login: {
    title: "Claude Code ist nicht angemeldet",
    body: "Melde dich unter Einstellungen > Verbindungen mit deinem Claude-Konto an. Die Anmeldung läuft über Claude Code selbst.",
    settings: "Anmelden",
  },
  apikey: {
    title: "Der API-Schlüssel fehlt",
    body: "Als Verbindung ist dein eigener API-Schlüssel gewählt, aber er ist nicht da. Trag ihn unter Einstellungen > Verbindungen ein oder wähl dort wieder dein Claude-Abo.",
    settings: "Verbindungen öffnen",
  },
  limit: { title: "Gerade geht nichts mehr", body: "Dein Claude-Kontingent ist aufgebraucht oder Claude ist überlastet. Versuch es später noch einmal." },
  crashed: { title: "Claude wurde beendet", body: "Claude Code hat sich unerwartet beendet." },
  server: {
    title: "Keine Verbindung zum Lernbegleiter",
    body: "Die Web-Version braucht den Lernbegleiter auf deinem Rechner. Starte ihn im Projektordner mit npm run web und klick dann auf „Erneut versuchen“. Die Beispiele rechts gehen auch ohne.",
  },
  other: { title: "Das hat nicht geklappt", body: "" },
};

function problem(kind: ProblemKind, message: string): void {
  const help = HELP[kind];
  const li = item("problem");
  const h = document.createElement("strong");
  h.textContent = help.title;
  const p = document.createElement("p");
  p.textContent = help.body || message;
  li.append(h, p);
  if (help.body && !help.settings) {
    const detail = document.createElement("p");
    detail.className = "detail";
    detail.textContent = message;
    li.append(detail);
  }
  const row = document.createElement("div");
  row.className = "row";
  if (help.settings) {
    const open = document.createElement("button");
    open.type = "button";
    open.className = "quiet";
    open.textContent = help.settings;
    open.addEventListener("click", () => void settings.open());
    row.append(open);
  }
  if (help.link) {
    const a = document.createElement("button");
    a.type = "button";
    a.className = "quiet";
    a.textContent = help.link[0];
    const url = help.link[1];
    a.addEventListener("click", () => api.openExternal(url));
    row.append(a);
  }
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "quiet";
  retry.textContent = "Erneut versuchen";
  retry.addEventListener("click", () => void api.reset());
  row.append(retry);
  li.append(row);
}

const STATES = { starting: "Claude startet …", ready: "Claude ist bereit", busy: "Claude denkt nach …", offline: "Claude ist nicht verbunden" } as const;
function setState(state: keyof typeof STATES): void {
  busy = state === "busy";
  const el = $("state");
  el.dataset.state = state;
  el.querySelector("span")!.textContent = STATES[state];
}

const drafts = new Map<string, HTMLLIElement>();
const tools = new Map<string, HTMLLIElement>();

api.onChat((e: ChatEvent) => {
  switch (e.type) {
    case "status":
      setState(e.state);
      break;
    case "text-delta": {
      let li = drafts.get(e.messageId);
      if (!li) {
        li = bubble("assistant", "");
        drafts.set(e.messageId, li);
      }
      li.textContent += e.text;
      break;
    }
    case "text": {
      const li = drafts.get(e.messageId) ?? bubble("assistant", "");
      drafts.set(e.messageId, li);
      li.textContent = e.text;
      break;
    }
    case "tool": {
      let li = tools.get(e.toolId);
      if (!li) {
        li = note(e.detail ?? "Claude arbeitet …", "tool working");
        tools.set(e.toolId, li);
      }
      if (e.phase === "progress" && e.steps) li.textContent = `Claude zeichnet die Erklärung … ${e.steps} ${e.steps === 1 ? "Schritt" : "Schritte"}`;
      if (e.phase === "done") {
        li.classList.remove("working");
        if (e.isError) {
          li.classList.add("failed");
          li.textContent = "Das Werkzeug meldete einen Fehler. Claude versucht es meist gleich noch einmal.";
        } else li.remove();
      }
      break;
    }
    case "turn-end":
      for (const li of tools.values()) li.classList.remove("working");
      break;
    case "problem":
      problem(e.kind, e.message);
      break;
  }
  $<HTMLButtonElement>("sendButton").setAttribute("aria-busy", String(busy));
});

$("compose").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  void ask(text);
});
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $<HTMLFormElement>("compose").requestSubmit();
  }
});

// ---------------------------------------------------------------- Gespeicherte Gespräche

/** Zeigt ein gespeichertes Gespräch im Chat; die letzte Erklärung liegt startbereit im Player. */
function renderChat(chat: SavedChat): void {
  closeHistory();
  messages.replaceChildren();
  drafts.clear();
  tools.clear();
  playerId = null;
  player.pause();
  let last: ShowScene | null = null;
  for (const it of chat.items as ChatItem[]) {
    if (it.kind === "user") item("user", false).textContent = it.text;
    else if (it.kind === "assistant") item("assistant", false).textContent = it.text;
    else {
      last = { playerId: it.playerId ?? "", topic: it.topic, steps: it.steps };
      sceneNote(last, true);
    }
  }
  messages.scrollTop = messages.scrollHeight;
  if (last) void showSaved(last, false);
  else {
    $("player").hidden = true;
    $("welcome").hidden = false;
  }
}

const history = $("history");
const historyList = $("historyList");
const historyButton = $<HTMLButtonElement>("historyButton");

function closeHistory(): void {
  history.hidden = true;
  messages.hidden = false;
  $("compose").hidden = false;
  historyButton.setAttribute("aria-expanded", "false");
}

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });
function when(ms: number): string {
  const d = new Date(ms);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `heute, ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
  return dateFormat.format(d);
}

async function openHistory(): Promise<void> {
  const loaded = await Promise.all([api.listChats(), api.currentChat()]).catch(() => null);
  if (!loaded) return void note("Der Verlauf ist gerade nicht erreichbar.");
  const [list, current] = loaded;
  historyList.replaceChildren();
  if (!list.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Noch keine gespeicherten Gespräche.";
    historyList.append(li);
  }
  for (const c of list as ChatSummary[]) {
    const li = document.createElement("li");
    if (c.id === current.id) li.classList.add("current");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "open";
    const title = document.createElement("span");
    title.className = "title";
    title.textContent = c.title;
    const time = document.createElement("span");
    time.className = "time";
    time.textContent = c.id === current.id ? `${when(c.updatedAt)} · gerade offen` : when(c.updatedAt);
    open.append(title, time);
    open.addEventListener("click", async () => {
      const chat = await api.openChat(c.id);
      if (chat) renderChat(chat);
      input.focus();
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "delete";
    del.title = "Gespräch löschen";
    del.setAttribute("aria-label", `Gespräch „${c.title}“ löschen`);
    del.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7zm4 2v8h2v-8zm4 0v8h2v-8z"/></svg>`;
    del.addEventListener("click", async () => {
      if (del.dataset.confirm !== "1") {
        // Zweimal klicken statt eines Dialogs: Ein Dialog würde das Fenster blockieren.
        del.dataset.confirm = "1";
        del.classList.add("confirm");
        del.textContent = "Wirklich löschen?";
        setTimeout(() => {
          if (!del.isConnected) return;
          del.dataset.confirm = "";
          del.classList.remove("confirm");
          del.title = "Gespräch löschen";
          del.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7zm4 2v8h2v-8zm4 0v8h2v-8z"/></svg>`;
        }, 4000);
        return;
      }
      await api.deleteChat(c.id);
      if (c.id === current.id) renderChat(await api.currentChat());
      await openHistory();
    });
    li.append(open, del);
    historyList.append(li);
  }
  messages.hidden = true;
  $("compose").hidden = true;
  history.hidden = false;
  historyButton.setAttribute("aria-expanded", "true");
}

historyButton.addEventListener("click", () => (history.hidden ? void openHistory() : closeHistory()));
$("historyClose").addEventListener("click", () => {
  closeHistory();
  input.focus();
});

$("reset").addEventListener("click", async () => {
  renderChat(await api.newChat());
  input.focus();
});

// ---------------------------------------------------------------- Begrüßung

for (const idea of ["Erklär mir, wie ein HTTP-Request abläuft", "Erklär mir Bubblesort", "Wie funktioniert ein Regenbogen?", "Was ist Rekursion?"]) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "quiet";
  b.textContent = idea;
  b.addEventListener("click", () => void ask(idea));
  $("ideas").append(b);
}
EXAMPLES.forEach((example, i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "link";
  b.textContent = example.scene.topic;
  b.addEventListener("click", () => show({ playerId: "", topic: example.scene.topic, steps: example.scene.steps }, false));
  $("examples").append(...(i ? [", ", b] : [b]));
});

setState("starting");
api.currentChat().then(
  (chat) => {
    // Hat man schon losgelegt, bevor der Verlauf da war, nichts überschreiben.
    if (!messages.children.length && chat.items.length) renderChat(chat);
  },
  () => {}, // Web-Version ohne Server: das meldet schon die Verbindung.
);
input.focus();
Object.assign(window, { player });
