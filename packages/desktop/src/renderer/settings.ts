/**
 * Einstellungen > Verbindungen: zeigt, wie es um Claude Code steht, und bietet an, was jeweils hilft
 * (installieren, anmelden, Pfad wählen, PATH ergänzen). Darunter der eigene API-Schlüssel.
 * Die ganze Arbeit macht der Hauptprozess (connections.ts); hier wird nur angezeigt und gefragt.
 */
import { mountElevenLabsSettings } from "@lernbegleiter/player";
import type { ActionResult, ClaudeCodeState, ConnectionInfo, DesktopApi } from "../shared.js";

export type SettingsTab = "connections" | "voice";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const STATE_TEXT: Record<ClaudeCodeState, string> = {
  searching: "Wird gesucht …",
  missing: "Nicht installiert",
  "logged-out": "Nicht angemeldet",
  ready: "Bereit",
  error: "Fehler",
};

const VIA_TEXT: Record<NonNullable<ConnectionInfo["claude"]["via"]>, string> = {
  settings: "gespeicherter Pfad",
  path: "im PATH",
  registry: "im PATH (frisch aus der Registry gelesen)",
  known: "an einem bekannten Installationsort",
  override: "fest vorgegeben (Testmodus)",
};

export interface SettingsOptions {
  /** Die ElevenLabs-Einstellungen wurden gespeichert oder gelöscht. */
  onVoiceChange?: () => void;
}

export function setupSettings(api: DesktopApi, options: SettingsOptions = {}): { open: (tab?: SettingsTab) => Promise<void> } {
  const dialog = $<HTMLDialogElement>("settings");
  let info: ConnectionInfo | null = null;
  let method = "script";
  /** Gehört die Ausgabe im Protokoll zur laufenden Aufgabe? Sonst beim nächsten Bild neu füllen. */
  let logKind: string | null = null;

  const msg = (id: string, text = "", bad = false) => {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle("bad", bad);
  };

  /** Ruft eine Aktion auf, sperrt den Knopf solange und zeigt das Ergebnis an. */
  async function act(button: HTMLButtonElement | null, msgId: string, run: () => Promise<ActionResult>): Promise<ActionResult | null> {
    if (button) button.disabled = true;
    msg(msgId);
    try {
      const r = await run();
      render(r.info);
      msg(msgId, r.message ?? "", !r.ok);
      return r;
    } catch {
      msg(msgId, "Das hat nicht geklappt: keine Verbindung zum Lernbegleiter.", true);
      return null;
    } finally {
      if (button) button.disabled = false;
    }
  }

  // ------------------------------------------------------------ Anzeige

  function render(next: ConnectionInfo): void {
    info = next;
    const c = next.claude;
    const status = $("ccStatus");
    status.dataset.state = c.state;
    status.querySelector("span")!.textContent =
      c.state === "ready" && c.loggedIn === null ? "Bereit (Anmeldung wird beim ersten Gespräch geprüft)" : STATE_TEXT[c.state];

    $("ccFacts").hidden = !c.path;
    $("ccVersion").textContent = c.version ?? "";
    $("ccPath").textContent = c.path ?? "";
    $("ccVia").textContent = c.via ? VIA_TEXT[c.via] : "";

    const saved = $("ccSavedFailed");
    saved.hidden = !c.savedPathFailed;
    saved.textContent = c.savedPathFailed
      ? c.path
        ? `Den gespeicherten Pfad ${c.savedPathFailed} gibt es nicht mehr. Claude Code wurde woanders gefunden; der neue Pfad ist gespeichert.`
        : `Den gespeicherten Pfad ${c.savedPathFailed} gibt es nicht mehr, und anderswo ist Claude Code auch nicht zu finden.`
      : "";
    const error = $("ccError");
    error.hidden = !c.message;
    error.textContent = c.message ?? "";

    $("ccPathHint").hidden = !(c.path && c.inTerminalPath === false && c.via !== "override");
    $("ccLogin").hidden = c.state !== "logged-out";
    $("ccInstall").hidden = c.state !== "missing" || !!next.task?.running;
    $("ccRescan").toggleAttribute("disabled", c.state === "searching");

    // Installationsmethoden (unter Windows zwei)
    const methods = $("ccMethods");
    if (methods.dataset.platform !== next.platform) {
      methods.dataset.platform = next.platform;
      methods.querySelectorAll("label").forEach((l) => l.remove());
      for (const m of next.installMethods) {
        const label = document.createElement("label");
        label.className = "method";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "installMethod";
        radio.value = m.id;
        radio.checked = m.id === method;
        radio.addEventListener("change", () => {
          method = m.id;
          showCommand();
          hideConfirm();
        });
        label.append(radio, ` ${m.label}`);
        methods.append(label);
      }
      methods.hidden = next.installMethods.length < 2;
    }
    showCommand();

    // Laufende oder zuletzt gelaufene Aufgabe
    const task = next.task;
    $("ccTask").hidden = !task;
    if (task) {
      $("ccTaskTitle").textContent = task.kind === "install" ? (task.running ? "Claude Code wird installiert …" : "Installation") : task.running ? "Anmeldung läuft …" : "Anmeldung";
      $("ccTaskCancel").hidden = !task.running;
      $("ccInputForm").hidden = !(task.running && task.kind === "login");
      if (logKind !== task.kind || !task.running) setLog(task.output);
      logKind = task.running ? task.kind : null;
      const result = $("ccTaskResult");
      result.textContent = task.running ? "" : (task.message ?? "");
      result.classList.toggle("bad", task.ok === false);
      result.classList.toggle("good", task.ok === true);
    }

    // Verbindungswahl
    const ccRadio = $<HTMLInputElement>("modeClaudeCode");
    const keyRadio = $<HTMLInputElement>("modeApiKey");
    ccRadio.checked = next.mode === "claude-code";
    keyRadio.checked = next.mode === "api-key";
    keyRadio.disabled = !next.apiKey.readable;
    $("ccCard").classList.toggle("active", next.mode === "claude-code");
    $("keyCard").classList.toggle("active", next.mode === "api-key");

    // API-Schlüssel
    $("keyStored").hidden = !next.apiKey.stored;
    $("keyMasked").textContent = next.apiKey.masked ?? "gespeichert";
    $("keyUnreadable").hidden = !next.apiKey.stored || next.apiKey.readable;
    $("keyLabel").textContent = next.apiKey.stored ? "Durch einen neuen Schlüssel ersetzen" : "Anthropic-API-Schlüssel";
  }

  function showCommand(): void {
    const m = info?.installMethods.find((x) => x.id === method) ?? info?.installMethods[0];
    if (m) method = m.id;
    $("ccCommand").textContent = m?.shown ?? "";
  }

  const log = $("ccLog");
  function setLog(text: string): void {
    log.textContent = text;
    log.scrollTop = log.scrollHeight;
    showLinks();
  }

  /** Nennt Claude Code bei der Anmeldung eine Adresse, wird sie ein Knopf (nur https). */
  function showLinks(): void {
    const urls = [...new Set(log.textContent?.match(/https:\/\/[^\s"'<>]+/g) ?? [])].slice(-2);
    const row = $("ccLinks");
    row.replaceChildren();
    if (logKind !== "login" && info?.task?.kind !== "login") return;
    for (const url of urls) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "quiet";
      b.textContent = "Anmeldeseite im Browser öffnen";
      b.title = url;
      b.addEventListener("click", () => api.openExternal(url));
      row.append(b);
    }
  }

  api.onConnection((e) => {
    if (e.type === "info") render(e.info);
    else if (!$("ccTask").hidden && logKind === e.kind) {
      const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
      log.textContent = ((log.textContent ?? "") + e.text).slice(-30_000);
      if (atEnd) log.scrollTop = log.scrollHeight;
      showLinks();
    }
  });

  // ------------------------------------------------------------ Aktionen

  $("ccRescan").addEventListener("click", async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    b.disabled = true;
    msg("ccMessage");
    try {
      render(await api.rescan());
    } catch {
      msg("ccMessage", "Keine Verbindung zum Lernbegleiter.", true);
    } finally {
      b.disabled = false;
    }
  });

  const pathForm = $<HTMLFormElement>("ccPathForm");
  const pathInput = $<HTMLInputElement>("ccPathInput");
  $("ccPickToggle").addEventListener("click", (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    pathForm.hidden = !pathForm.hidden;
    b.setAttribute("aria-expanded", String(!pathForm.hidden));
    if (!pathForm.hidden) {
      pathInput.placeholder = info?.platform === "win32" ? "C:\\Users\\du\\.local\\bin\\claude.exe" : "/home/du/.local/bin/claude";
      if (!pathInput.value && info?.claude.path) pathInput.value = info.claude.path;
      pathInput.focus();
    }
  });
  if (api.pickClaudePath) {
    const browse = $<HTMLButtonElement>("ccBrowse");
    browse.hidden = false;
    browse.addEventListener("click", async () => {
      const picked = await api.pickClaudePath!().catch(() => null);
      if (picked) {
        pathInput.value = picked;
        pathForm.requestSubmit();
      }
    });
  }
  pathForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = await act(pathForm.querySelector<HTMLButtonElement>("button[type=submit]"), "ccMessage", () => api.setClaudePath(pathInput.value));
    if (r?.ok) {
      pathForm.hidden = true;
      $("ccPickToggle").setAttribute("aria-expanded", "false");
    }
  });

  $("ccAddPath").addEventListener("click", (e) => void act(e.currentTarget as HTMLButtonElement, "ccMessage", () => api.addToPath()));

  // Installieren: erst den Befehl zeigen, dann nachfragen, erst dann ausführen.
  const hideConfirm = () => {
    $("ccConfirm").hidden = true;
    $("ccInstallRow").hidden = false;
  };
  $("ccInstallButton").addEventListener("click", () => {
    $("ccConfirm").hidden = false;
    $("ccInstallRow").hidden = true;
    $("ccConfirmYes").focus();
  });
  $("ccConfirmNo").addEventListener("click", () => {
    hideConfirm();
    $("ccInstallButton").focus();
  });
  $("ccConfirmYes").addEventListener("click", async (e) => {
    hideConfirm();
    logKind = null;
    await act(e.currentTarget as HTMLButtonElement, "ccMessage", () => api.install(method));
    $("ccLog").focus();
  });

  $("ccLogin").addEventListener("click", (e) => {
    logKind = null;
    void act(e.currentTarget as HTMLButtonElement, "ccMessage", () => api.login());
  });
  $("ccTaskCancel").addEventListener("click", () => void api.cancelTask().catch(() => {}));
  $("ccInputForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>("ccInput");
    if (!input.value.trim()) return;
    void api.taskInput(input.value.trim()).catch(() => {});
    input.value = "";
  });

  // Verbindungswahl: nur auf ausdrücklichen Klick.
  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
    radio.addEventListener("change", async () => {
      if (!radio.checked) return;
      const r = await act(null, radio.value === "api-key" ? "keyMessage" : "ccMessage", () => api.setMode(radio.value as ConnectionInfo["mode"]));
      if (!r?.ok && info) render(info);
    });
  }

  const keyForm = $<HTMLFormElement>("keyForm");
  keyForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>("keyInput");
    const r = await act(keyForm.querySelector<HTMLButtonElement>("button[type=submit]"), "keyMessage", () => api.saveApiKey(input.value));
    // Der Schlüssel bleibt nicht im Fenster stehen.
    if (r?.ok) input.value = "";
  });
  const del = $<HTMLButtonElement>("keyDelete");
  del.addEventListener("click", async () => {
    // Zweimal klicken statt eines Dialogs (wie beim Löschen eines Gesprächs).
    if (del.dataset.confirm !== "1") {
      del.dataset.confirm = "1";
      del.textContent = "Wirklich löschen?";
      setTimeout(() => {
        del.dataset.confirm = "";
        del.textContent = "Löschen";
      }, 4000);
      return;
    }
    del.dataset.confirm = "";
    del.textContent = "Löschen";
    await act(del, "keyMessage", () => api.deleteApiKey());
  });

  // ------------------------------------------------------------ Stimme (ElevenLabs)

  // Dasselbe Formular und dieselben Einstellungen wie früher im Player; der Schlüssel bleibt im Fenster
  // (localStorage) und geht direkt an ElevenLabs, nie an den Lernbegleiter oder an Claude.
  mountElevenLabsSettings($("voiceSetup"), { onChange: () => options.onVoiceChange?.() });

  // ------------------------------------------------------------ Tabs

  const tabs: Record<SettingsTab, [HTMLElement, HTMLElement]> = {
    connections: [$("tabConnections"), $("panelConnections")],
    voice: [$("tabVoice"), $("panelVoice")],
  };
  function showTab(name: SettingsTab, focus = false): void {
    for (const [key, [tab, panel]] of Object.entries(tabs) as [SettingsTab, [HTMLElement, HTMLElement]][]) {
      const on = key === name;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      panel.hidden = !on;
      if (on && focus) tab.focus();
    }
  }
  const order = Object.keys(tabs) as SettingsTab[];
  for (const name of order) {
    const tab = tabs[name][0];
    tab.addEventListener("click", () => showTab(name));
    tab.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      showTab(order[(order.indexOf(name) + step + order.length) % order.length]!, true);
    });
  }

  // ------------------------------------------------------------ Öffnen und Schließen

  $("settingsClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    // Klick auf den abgedunkelten Hintergrund schließt.
    if (e.target === dialog) dialog.close();
  });

  /** Öffnet die Einstellungen (auf dem Tab `tab`). Erfüllt, sobald sie wieder geschlossen sind. */
  async function open(tab: SettingsTab = "connections"): Promise<void> {
    showTab(tab);
    // "close" kommt verzögert. Wurde der Dialog eben erst geschlossen und gleich wieder geöffnet, kommt noch
    // das alte Ereignis an, während er offen ist: das zählt nicht.
    const closed = new Promise<void>((resolve) => {
      const onClose = () => {
        if (dialog.open) return;
        dialog.removeEventListener("close", onClose);
        resolve();
      };
      dialog.addEventListener("close", onClose);
    });
    if (!dialog.open) dialog.showModal();
    if (tab === "voice") $("voiceSetup").querySelector<HTMLInputElement>("input")?.focus();
    try {
      render(await api.connection());
    } catch {
      msg("ccMessage", "Keine Verbindung zum Lernbegleiter.", true);
    }
    return closed;
  }

  return { open };
}
