/** Der Hauptprozess der Desktop-App: Fenster, Claude im Hintergrund und der Lernbegleiter-Server. */
import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, session, shell } from "electron";
import { LernbegleiterCore } from "./core.js";

// Für Tests: eigener Datenordner, damit nichts vom echten Profil berührt wird.
if (process.env.LERNBEGLEITER_USERDATA) app.setPath("userData", process.env.LERNBEGLEITER_USERDATA);
app.setName("Lernbegleiter");

if (!app.requestSingleInstanceLock()) app.quit();

let win: BrowserWindow | null = null;
let core: LernbegleiterCore | null = null;

const send = (channel: string, ...args: unknown[]) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
};

async function boot(): Promise<void> {
  // Windows und Linux brauchen keine Menüleiste. Auf dem Mac hängen aber Kopieren, Einfügen,
  // Rückgängig und Beenden (⌘C, ⌘V, ⌘Z, ⌘Q) am App-Menü: ohne Menü gingen sie im Textfeld nicht.
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]) : null);
  // Der Player braucht keine Kamera, kein Mikrofon, nichts dergleichen.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));

  const c = await LernbegleiterCore.create({
    dataDir: app.getPath("userData"),
    ...(process.env.LERNBEGLEITER_MODEL ? { model: process.env.LERNBEGLEITER_MODEL } : {}),
    // Der API-Schlüssel wird mit dem Schlüsselbund des Systems verschlüsselt, wenn es einen gibt.
    cipher: safeStorage.isEncryptionAvailable() ? { encrypt: (t) => safeStorage.encryptString(t), decrypt: (b) => safeStorage.decryptString(b) } : null,
    out: (m) => {
      if (m.kind === "chat") send("chat:event", m.event);
      else if (m.kind === "connection") send("connection:event", m.event);
      else if (m.kind === "show") send("player:show", m.scene);
      else send("player:command", m.playerId, m.command);
    },
  });
  core = c;

  ipcMain.handle("chat:send", (_e, text: unknown, shown: unknown, files: unknown) => c.send(text, shown, files));
  ipcMain.handle("chat:reset", () => c.reset());
  ipcMain.handle("chats:current", () => c.currentChat());
  ipcMain.handle("chats:list", () => c.listChats());
  ipcMain.handle("chats:open", (_e, id: unknown) => c.openChat(id));
  ipcMain.handle("chats:new", () => c.newChat());
  ipcMain.handle("chats:delete", (_e, id: unknown) => c.deleteChat(id));
  ipcMain.handle("player:restore", (_e, playerId: unknown, scene: unknown) => c.restoreScene(playerId, scene));
  const conn = c.connections;
  ipcMain.handle("conn:info", () => conn.info());
  ipcMain.handle("conn:rescan", async () => (await conn.refresh(), conn.info()));
  ipcMain.handle("conn:setPath", (_e, path: unknown) => conn.setClaudePath(path));
  ipcMain.handle("conn:pickPath", async () => {
    const options: Electron.OpenDialogOptions = {
      title: "Claude Code auswählen",
      properties: ["openFile", "dontAddToRecent"],
      ...(process.platform === "win32" ? { filters: [{ name: "Claude Code", extensions: ["exe", "cmd"] }] } : {}),
    };
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  ipcMain.handle("conn:install", (_e, method: unknown) => conn.install(method));
  ipcMain.handle("conn:login", () => conn.login());
  ipcMain.handle("conn:input", (_e, text: unknown) => conn.taskInput(text));
  ipcMain.handle("conn:cancel", () => conn.cancelTask());
  ipcMain.handle("conn:addToPath", () => conn.addToPath());
  ipcMain.handle("conn:saveKey", (_e, key: unknown) => conn.saveApiKey(key));
  ipcMain.handle("conn:deleteKey", () => conn.deleteApiKey());
  ipcMain.handle("conn:setMode", (_e, mode: unknown) => conn.setMode(mode));
  ipcMain.on("player:report", (_e, playerId: unknown, state: unknown, question: unknown) => c.report(playerId, state, question));
  ipcMain.on("open:external", (_e, url: unknown) => {
    if (typeof url === "string" && /^https:\/\//.test(url)) void shell.openExternal(url);
  });

  createWindow();
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 560,
    title: "Lernbegleiter",
    backgroundColor: "#eef1f2",
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // Die Erklärung soll nach der Frage sofort sprechen dürfen.
      autoplayPolicy: "no-user-gesture-required",
    },
  });
  win.once("ready-to-show", () => win?.show());
  // Nichts darf das Fenster woandershin führen; Links öffnen im Browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.once("did-finish-load", () => void core?.start());
  void win.loadFile(join(__dirname, "renderer", "index.html"), { query: process.env.LERNBEGLEITER_MUTED ? { stumm: "1" } : {} });
  win.on("closed", () => {
    win = null;
  });
}

app.on("second-instance", () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(boot, (error) => {
  console.error(error);
  app.quit();
});

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  void core?.close();
});
