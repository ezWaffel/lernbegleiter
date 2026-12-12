/** Die einzige Brücke zwischen Fenster und Hauptprozess. Das Fenster bekommt keinen Zugriff auf Node. */
import { contextBridge, ipcRenderer } from "electron";
import type { ChatEvent, ConnectionEvent, DesktopApi, PlayerCommand, ShowScene } from "./shared.js";

const api: DesktopApi = {
  send: (text, shown, files) => ipcRenderer.invoke("chat:send", text, shown, files),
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
  connection: () => ipcRenderer.invoke("conn:info"),
  rescan: () => ipcRenderer.invoke("conn:rescan"),
  setClaudePath: (path) => ipcRenderer.invoke("conn:setPath", path),
  pickClaudePath: () => ipcRenderer.invoke("conn:pickPath"),
  install: (method) => ipcRenderer.invoke("conn:install", method),
  login: () => ipcRenderer.invoke("conn:login"),
  taskInput: (text) => ipcRenderer.invoke("conn:input", text),
  cancelTask: () => ipcRenderer.invoke("conn:cancel"),
  addToPath: () => ipcRenderer.invoke("conn:addToPath"),
  saveApiKey: (key) => ipcRenderer.invoke("conn:saveKey", key),
  deleteApiKey: () => ipcRenderer.invoke("conn:deleteKey"),
  setMode: (mode) => ipcRenderer.invoke("conn:setMode", mode),
  onConnection: (listener) => void ipcRenderer.on("connection:event", (_e, event: ConnectionEvent) => listener(event)),
  muted: new URLSearchParams(location.search).has("stumm"),
};

contextBridge.exposeInMainWorld("lernbegleiter", api);
