import { App } from "@modelcontextprotocol/ext-apps";

const satz = document.getElementById("satz")!;
const knopf = document.getElementById("los") as HTMLButtonElement;
const protokoll = document.getElementById("protokoll")!;
const log = (zeile: string) => {
  protokoll.textContent += `${zeile}\n`;
};

const app = new App({ name: "Ton-Test", version: "0.1.0" });
app.ontoolinput = ({ arguments: args }) => {
  if (typeof args?.text === "string" && args.text.trim()) satz.textContent = args.text;
};
app.connect().then(
  () => log("Verbindung zum Host steht."),
  () => log("Kein Host gefunden (läuft als normale Seite)."),
);

// Für automatische Tests: ?volume wird vom Test-Host gesetzt, sonst volle Lautstärke.
const volume = (window as { __lernbegleiterVolume?: number }).__lernbegleiterVolume ?? 1;

knopf.addEventListener("click", () => {
  if (!("speechSynthesis" in window)) {
    log("FEHLER: speechSynthesis ist hier nicht vorhanden.");
    return;
  }
  const text = satz.textContent ?? "";
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "de-DE";
  u.volume = volume;
  const stimme = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith("de") && v.localService);
  if (stimme) u.voice = stimme;
  const start = performance.now();
  u.onstart = () => log(`START nach ${Math.round(performance.now() - start)} ms, Stimme: ${u.voice?.name ?? "Standard"}`);
  u.onend = () => log(`ENDE nach ${Math.round(performance.now() - start)} ms`);
  u.onerror = (e) => log(`FEHLER: ${e.error}`);
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
});
