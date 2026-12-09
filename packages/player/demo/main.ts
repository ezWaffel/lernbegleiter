/** Testseite: der Player als ganz normale Webseite, ohne MCP. Netzwerk nur für die Stimme Thorsten. */
import { BROKEN_SCENE, EXAMPLES } from "../src/examples.js";
import { elevenLabsVoice, ExplanationPlayer, PiperSpeech, WebSpeech } from "../src/index.js";
import type { Theme } from "../src/types.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const json = $<HTMLTextAreaElement>("json");
const warnings = $("warnings");
let current = EXAMPLES[0]!;

const addWarning = (text: string) => {
  const li = document.createElement("li");
  li.textContent = text;
  warnings.append(li);
};

// ?stumm: Stimme läuft unhörbar mit (für automatische Tests).
const query = new URLSearchParams(location.search);
const player = new ExplanationPlayer($("player"), {
  keyboard: "global",
  askHint: "Auf dieser Testseite antwortet kein Claude. Es erscheinen die vorbereiteten Beispiel-Schritte.",
  onWarning: addWarning,
  voices: [
    { id: "system", label: "Systemstimme", create: () => new WebSpeech(query.has("stumm") ? 0 : 1) },
    { id: "thorsten", label: "Thorsten", create: () => new PiperSpeech({ volume: query.has("stumm") ? 0 : 1 }) },
    elevenLabsVoice({ volume: query.has("stumm") ? 0 : 1 }),
  ],
  onAsk: (_question, state) => {
    player.insertSteps(state.currentStepId ?? current.insert.afterStepId, current.insert.steps);
    return { ok: true };
  },
});

function load(scene: unknown): void {
  warnings.replaceChildren();
  player.playScene(scene);
}

function choose(key: string): void {
  const example = EXAMPLES.find((e) => e.key === key);
  if (example) current = example;
  for (const b of $("examples").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.key === key));
  const scene = example ? example.scene : BROKEN_SCENE;
  $("question").textContent = example ? example.insert.question : "Was war das gerade?";
  json.value = JSON.stringify(scene, null, 2);
  $("error").textContent = "";
  load(scene);
}

for (const [key, name] of [...EXAMPLES.map((e) => [e.key, e.scene.topic] as const), ["kaputt", "Kaputte Szene"] as const]) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.key = key;
  b.textContent = name;
  b.addEventListener("click", () => choose(key));
  $("examples").append(b);
}

$("load").addEventListener("click", () => {
  try {
    const scene = JSON.parse(json.value) as unknown;
    $("error").textContent = "";
    load(scene);
  } catch (e) {
    $("error").textContent = `Das ist kein gültiges JSON: ${(e as Error).message}`;
  }
});

$("insert").addEventListener("click", () => {
  const state = player.getState();
  const started = state.status !== "ready" && state.status !== "empty";
  // Läuft die Erklärung, kommt die Antwort genau hier. Sonst an die vorbereitete Stelle.
  player.insertSteps((started && state.currentStepId) || current.insert.afterStepId, current.insert.steps);
});

const dark = matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => {
  const theme = $<HTMLSelectElement>("theme").value as Theme;
  player.setTheme(theme);
  document.documentElement.dataset.theme = theme === "auto" ? (dark.matches ? "dark" : "light") : theme;
};
$("theme").addEventListener("change", applyTheme);
dark.addEventListener("change", applyTheme);
applyTheme();

choose("http");
Object.assign(window, { player });
