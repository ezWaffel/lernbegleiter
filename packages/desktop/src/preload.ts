/** Die einzige Brücke zwischen Fenster und Hauptprozess. Das Fenster bekommt keinen Zugriff auf Node. */
import { contextBridge, ipcRenderer } from "electron";
import type { ChatEvent, DesktopApi, PlayerCommand, ShowScene } from "./shared.js";

const api: DesktopApi = {
  send: (text, shown) => ipcRenderer.invoke("chat:send", text, shown),
  reset: () => ipcRenderer.invoke("chat:reset"),
  currentChat: () => ipcRenderer.invoke("chats:current"),
  listChats: () => ipcRenderer.invoke("chats:list"),
  openChat: (id) => ipcRenderer.invoke("chats:open", id),
  newChat: () => ipcRenderer.invoke("chats:new"),
  deleteChat: (id) => ipcRenderer.invoke("chats:delete", id),
  restoreScene: (playerId, scene) => ipcRenderer.invoke("player:restore", playerId, scene),
  report: (playerId, state, question) => ipcRenderer.send("player:report", playerId, state, question),
  openExternal: (url) => ipcRenderer.send("open:external", url),
  onChat: (listener) => void ipcRenderer.on("chat:event", (_e, event: ChatEvent) => listener(event)),
  onShow: (listener) => void ipcRenderer.on("player:show", (_e, scene: ShowScene) => listener(scene)),
  onCommand: (listener) => void ipcRenderer.on("player:command", (_e, playerId: string, command: PlayerCommand) => listener(playerId, command)),
  muted: new URLSearchParams(location.search).has("stumm"),
};

contextBridge.exposeInMainWorld("lernbegleiter", api);
