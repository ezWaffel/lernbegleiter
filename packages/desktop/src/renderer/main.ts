/**
 * Das Fenster: Chat mit Claude links, Player rechts. Dasselbe Fenster für die Desktop-App und die
 * Web-Version; in der Desktop-App kommt die Brücke aus preload.ts, im Browser aus web-api.ts.
 */
import { elevenLabsVoice, ExplanationPlayer, PiperSpeech, WebSpeech, type PlayerState } from "@lernbegleiter/player";
import { EXAMPLES } from "@lernbegleiter/player/examples";
import { cleanScene } from "@lernbegleiter/player/model";
import { createWebApi } from "./web-api.js";
import { setupSettings } from "./settings.js";
import { fileChip, setupAttachments, type FileKind } from "./attach.js";
import type { Attachment, ChatEvent, ChatItem, ChatSummary, DesktopApi, PlayerCommand, ProblemKind, SavedChat, ShowScene } from "../shared.js";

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
  dropLive();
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

// ---------------------------------------------------------------- Schon abspielen, während Claude schreibt

/**
 * Eine Erklärung oder Antwort, die gerade entsteht und schon läuft. `given`: wie viele von Claudes
 * Schritten der Player schon hat. Die endgültige Fassung kommt danach über onShow bzw. onCommand.
 */
let live: { toolId: string; tool: "show_explanation" | "insert_steps"; given: number } | null = null;
/** Entwürfe, die nicht mehr gespielt werden (der Nutzer hat inzwischen etwas anderes geöffnet). */
const dropped = new Set<string>();

function dropLive(): void {
  if (!live) return;
  dropped.add(live.toolId);
  if (live.tool === "show_explanation") player.endStream();
  else player.endInsert();
  live = null;
}

function onDraft(e: Extract<ChatEvent, { type: "draft" }>): void {
  if (dropped.has(e.toolId)) return;
  if (live && live.toolId === e.toolId) {
    if (e.steps.length <= live.given) return;
    const more = e.steps.slice(live.given);
    live.given = e.steps.length;
    if (live.tool === "show_explanation") player.appendSteps(more);
    else player.appendInsert(more);
    return;
  }
  if (!e.steps.length) return;
  if (e.tool === "show_explanation") {
    dropLive();
    playerId = null;
    $("welcome").hidden = true;
    $("player").hidden = false;
    player.playScene({ topic: e.topic ?? "Erklärung", steps: e.steps }, { streaming: true });
    player.resume();
    live = { toolId: e.toolId, tool: e.tool, given: e.steps.length };
    return;
  }
  // Eine Antwort nur in die Erklärung, zu der sie gehört, und nur hinter einen Schritt, den es gibt.
  if (!playerId || (e.playerId && e.playerId !== playerId) || !e.afterStepId) return;
  if (!player.getState().steps.some((x) => x.id === e.afterStepId)) return;
  dropLive();
  if (!player.insertSteps(e.afterStepId, e.steps, { streaming: true }).length) return;
  live = { toolId: e.toolId, tool: e.tool, given: e.steps.length };
  report(player.getState());
}

/** Das Werkzeug ist fertig, aber die endgültige Fassung kam nicht (Fehler): mit dem Gespielten aufhören. */
function liveToolDone(toolId: string, failed: boolean): void {
  if (!live || live.toolId !== toolId) return;
  const close = () => {
    if (live?.toolId !== toolId) return;
    dropLive();
  };
  // Bei Erfolg ist die endgültige Fassung schon unterwegs; nur falls sie ausbleibt, hier abschließen.
  if (failed) close();
  else setTimeout(close, 3000);
}

api.onShow((scene) => {
  if (live?.tool === "show_explanation") {
    // Die Erklärung läuft schon: nur die endgültige Fassung übernehmen und beim Server anmelden.
    live = null;
    playerId = scene.playerId || null;
    player.endStream({ topic: scene.topic, steps: scene.steps });
    report(player.getState());
  } else show(scene);
  sceneNote(scene, false);
});

api.onCommand((id: string, command: PlayerCommand) => {
  if (id !== playerId) return;
  if (command.type === "insert" && live?.tool === "insert_steps") {
    live = null;
    player.endInsert({ afterStepId: command.afterStepId, steps: command.steps });
  } else if (command.type === "insert") player.insertSteps(command.afterStepId, command.steps);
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

async function ask(text: string, state = player.getState(), files: Attachment[] = [], infos: { name: string; kind: FileKind }[] = []): Promise<void> {
  if (state.status === "playing") player.pauseForAnswer();
  const prefix = context(player.getState());
  const li = userBubble(text, infos);
  try {
    const result = await api.send(prefix + text, text, files.length ? files : undefined);
    for (const error of result?.errors ?? []) note(error, "note warn");
    // Keine Datei war lesbar und keine Frage dabei: Dann ging nichts raus.
    if (result && !result.sent) li.remove();
  } catch (error) {
    note(`Die Nachricht ging nicht raus: ${error instanceof Error ? error.message : String(error)}`, "note warn");
  }
}

// ---------------------------------------------------------------- Chat

function item(kind: string, smooth = true): HTMLLIElement {
  const li = document.createElement("li");
  li.className = kind;
  messages.append(li);
  li.scrollIntoView({ block: "end", behavior: smooth ? "smooth" : "instant" });
  return li;
}

/** Eine eigene Nachricht, mit den angehängten Dateien darüber. */
function userBubble(text: string, files: readonly { name: string; kind: FileKind }[] = [], smooth = true): HTMLLIElement {
  const li = item("user", smooth);
  if (files.length) {
    const ul = document.createElement("ul");
    ul.className = "files";
    ul.setAttribute("aria-label", "Angehängte Dateien");
    ul.append(...files.map((f) => fileChip(f)));
    li.append(ul);
  }
  if (text) li.append(text);
  else li.classList.add("only-files");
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
    case "draft":
      onDraft(e);
      break;
    case "tool": {
      if (e.phase === "done") liveToolDone(e.toolId, e.isError === true);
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
      if (live) liveToolDone(live.toolId, false);
      for (const li of tools.values()) li.classList.remove("working");
      break;
    case "problem":
      problem(e.kind, e.message);
      break;
  }
  $<HTMLButtonElement>("sendButton").setAttribute("aria-busy", String(busy));
});

// ---------------------------------------------------------------- Dateien anhängen

const compose = $<HTMLFormElement>("compose");
const fileInput = $<HTMLInputElement>("fileInput");
const attachments = setupAttachments($("pending"));

function addFiles(files: Iterable<File>): void {
  for (const error of attachments.add(files)) note(error, "note warn");
  input.focus();
}

$("attachButton").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  if (fileInput.files) addFiles([...fileInput.files]);
  fileInput.value = "";
});
// Fotos oder Bildschirmfotos aus der Zwischenablage.
input.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
  addFiles(files);
});
// Ziehen und Ablegen auf den Chat. Überall sonst darf eine abgelegte Datei das Fenster nicht ersetzen.
const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
let dragDepth = 0;
const chatPanel = compose.closest(".chat") ?? compose;
document.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = chatPanel.contains(e.target as Node) && !compose.hidden ? "copy" : "none";
});
document.addEventListener("drop", (e) => {
  if (hasFiles(e)) e.preventDefault();
});
chatPanel.addEventListener("dragenter", (e) => {
  if (!hasFiles(e as DragEvent) || compose.hidden) return;
  dragDepth++;
  compose.classList.add("dragging");
});
chatPanel.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) compose.classList.remove("dragging");
});
chatPanel.addEventListener("drop", (e) => {
  dragDepth = 0;
  compose.classList.remove("dragging");
  const files = [...((e as DragEvent).dataTransfer?.files ?? [])];
  if (files.length && !compose.hidden) addFiles(files);
});

compose.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text && !attachments.count()) return;
  input.value = "";
  void attachments.take().then(({ files, infos, errors }) => {
    for (const error of errors) note(error, "note warn");
    if (!text && !files.length) return;
    return ask(text, player.getState(), files, infos);
  });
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
    if (it.kind === "user") userBubble(it.text, it.files ?? [], false);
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
  b.addEventListener("click", () => show({ playerId: "", ...cleanScene(example.scene).value }, false));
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
