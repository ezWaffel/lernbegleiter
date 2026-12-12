/**
 * Die Brücke für die Web-Version: dasselbe wie preload.ts in der Desktop-App, nur über HTTP.
 * Aufrufe gehen als POST an api/<name>, Ereignisse kommen als Server-Sent Events von api/events.
 */
import type { ActionResult, ChatEvent, ConnectionEvent, ConnectionInfo, DesktopApi, PlayerCommand, SavedChat, ShowScene } from "../shared.js";

export function createWebApi(base = "./api/"): DesktopApi {
  const chat = new Set<(e: ChatEvent) => void>();
  const show = new Set<(s: ShowScene) => void>();
  const command = new Set<(id: string, c: PlayerCommand) => void>();
  const connection = new Set<(e: ConnectionEvent) => void>();
  const emit = (e: ChatEvent) => chat.forEach((l) => l(e));

  async function call<T>(name: string, ...args: unknown[]): Promise<T> {
    const res = await fetch(base + name, {
      method: "POST",
      headers: { "content-type": "application/json", "x-lernbegleiter": "1" },
      body: JSON.stringify(args),
      keepalive: name === "report",
    });
    if (!res.ok) {
      const why = await res.json().then((j: { error?: unknown }) => (typeof j.error === "string" ? j.error : ""), () => "");
      throw new Error(why || `${name}: ${res.status}`);
    }
    return ((await res.json()) as { result: T }).result;
  }

  // Ereignisse. Bricht die Verbindung ab (Server beendet), versucht der Browser es selbst wieder.
  const events = new EventSource(`${base}events`);
  let connected = false;
  let everConnected = false;
  let reported = false;
  events.addEventListener("open", () => {
    connected = everConnected = true;
    reported = false;
  });
  events.addEventListener("error", () => {
    if (!connected && reported) return;
    connected = false;
    reported = true;
    emit({ type: "status", state: "offline" });
    emit({
      type: "problem",
      kind: "server",
      message: everConnected ? "Die Verbindung zum Lernbegleiter ist abgebrochen." : "Der Lernbegleiter läuft auf diesem Rechner nicht.",
    });
  });
  events.addEventListener("chat", (m) => emit(JSON.parse((m as MessageEvent).data)));
  events.addEventListener("show", (m) => {
    const scene = JSON.parse((m as MessageEvent).data) as ShowScene;
    show.forEach((l) => l(scene));
  });
  events.addEventListener("connection", (m) => {
    const e = JSON.parse((m as MessageEvent).data) as ConnectionEvent;
    connection.forEach((l) => l(e));
  });
  events.addEventListener("command", (m) => {
    const { playerId, command: c } = JSON.parse((m as MessageEvent).data) as { playerId: string; command: PlayerCommand };
    command.forEach((l) => l(playerId, c));
  });

  return {
    send: (text, shown, files) => call("send", text, shown, files),
    // Ohne Verbindung hilft nur, die Seite neu zu laden (der Server läuft vielleicht wieder).
    reset: () => (connected ? call("reset") : Promise.resolve(location.reload())),
    currentChat: () => call<SavedChat>("currentChat"),
    listChats: () => call("listChats"),
    openChat: (id) => call("openChat", id),
    newChat: () => call("newChat"),
    deleteChat: (id) => call("deleteChat", id),
    restoreScene: (playerId, scene) => call("restoreScene", playerId, scene),
    report: (playerId, state, question) => void call("report", playerId, state, question).catch(() => {}),
    openExternal: (url) => void window.open(url, "_blank", "noopener,noreferrer"),
    onChat: (l) => void chat.add(l),
    onShow: (l) => void show.add(l),
    onCommand: (l) => void command.add(l),
    connection: () => call<ConnectionInfo>("connection"),
    rescan: () => call<ConnectionInfo>("rescan"),
    setClaudePath: (path) => call<ActionResult>("setClaudePath", path),
    install: (method) => call<ActionResult>("install", method),
    login: () => call<ActionResult>("login"),
    taskInput: (text) => call("taskInput", text),
    cancelTask: () => call("cancelTask"),
    addToPath: () => call<ActionResult>("addToPath"),
    saveApiKey: (key) => call<ActionResult>("saveApiKey", key),
    deleteApiKey: () => call<ActionResult>("deleteApiKey"),
    setMode: (mode) => call<ActionResult>("setMode", mode),
    onConnection: (l) => void connection.add(l),
    muted: new URLSearchParams(location.search).has("stumm"),
  };
}
