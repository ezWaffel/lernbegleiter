import { readFile } from "node:fs/promises";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { cleanScene, describeElement, computeVisual, type PlayerState } from "@lernbegleiter/player/model";
import { InsertedStepsSchema, StepsSchema, strictIssues, toJsonSchema, TopicSchema } from "@lernbegleiter/player/schema";
import * as z from "zod";
import type { PlayerEntry, PlayerStore } from "./store.js";

export const PLAYER_URI = "ui://lernbegleiter/player.html";

/**
 * Claude sieht das strenge Schema, angenommen wird nachsichtig: Ein einzelnes falsches Feld soll
 * nicht die ganze Erklärung verhindern. Was nicht passt, wird übersprungen und Claude gemeldet.
 */
const lenient = (strict: z.ZodType) => z.unknown().meta(toJsonSchema(strict));

const playerIdField = z
  .string()
  .max(60)
  .optional()
  .describe("ID des Players aus dem Ergebnis von show_explanation. Immer mitgeben, wenn bekannt; ohne sie gilt der zuletzt in dieser Sitzung gezeigte Player.");

const text = (t: string, extra: Partial<CallToolResult> = {}): CallToolResult => ({ content: [{ type: "text", text: t }], ...extra });
const fail = (t: string): CallToolResult => text(t, { isError: true });
const limit = (list: string[], n = 8) => (list.length > n ? [...list.slice(0, n), `... und ${list.length - n} weitere`] : list);

const STATUS: Record<PlayerState["status"], string> = {
  empty: "leer",
  ready: "noch nicht gestartet (der Nutzer muss auf Start drücken)",
  playing: "läuft",
  paused: "angehalten",
  ended: "zu Ende",
};

function describe(entry: PlayerEntry): string {
  const s = entry.state;
  const order = entry.steps.map((x) => x.id).join(", ");
  if (!s) {
    return [
      `Thema: ${entry.topic}`,
      `playerId: ${entry.id}`,
      "Der Player hat sich noch nicht gemeldet. Vermutlich wurde er noch nicht angezeigt oder ist geschlossen.",
      `Schritte in Reihenfolge: ${order}`,
    ].join("\n");
  }
  const index = entry.steps.findIndex((x) => x.id === s.currentStepId);
  const next = entry.steps[index + 1];
  return [
    `Thema: ${s.topic}`,
    `playerId: ${entry.id}`,
    `Status: ${STATUS[s.status]}${s.waitingForAnswer ? ", wartet auf die Antwort auf eine Frage" : ""}`,
    `Aktueller Schritt: ${s.currentStepId ?? "keiner"} (${s.stepIndex + 1} von ${s.stepCount})`,
    `Text dieses Schritts: ${s.say || "(keiner)"}`,
    s.sentence && s.sentence !== s.say ? `Gerade beim Satz: ${s.sentence}` : "",
    s.note ? `Notiz im Bild: ${s.note}` : "",
    `Im Bild:${s.visible.length ? `\n${s.visible.map((v) => `- ${v.type} "${v.id}": ${v.text}`).join("\n")}` : " nichts"}`,
    s.highlighted.length ? `Hervorgehoben: ${s.highlighted.join(", ")}` : "",
    s.quiz
      ? `Quiz in ${s.quiz.stepId}: "${s.quiz.question}" (richtig: "${s.quiz.options[s.quiz.answer - 1]}")` +
        (s.quiz.chosen ? `, gewählt: "${s.quiz.options[s.quiz.chosen - 1]}"` : ", noch nicht beantwortet")
      : "",
    entry.openQuestion ? `Offene Frage des Nutzers aus dem Player: "${entry.openQuestion}"` : "",
    next ? `Danach käme ${next.id}: ${next.say}` : "Das ist der letzte Schritt.",
    `Schritte in Reihenfolge: ${order}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export interface ServerOptions {
  /** Der Player startet von selbst (Desktop-App), statt auf einen Klick zu warten (Chat-Widget). */
  autoplay?: boolean;
}

export function createLernbegleiterServer(store: PlayerStore, session: string, options: ServerOptions = {}): McpServer {
  const server = new McpServer(
    { name: "lernbegleiter", title: "Lernbegleiter", version: "0.1.0" },
    {
      instructions:
        "Der Lernbegleiter erklärt Themen visuell und mit eigener Stimme in einem Player im Chat. " +
        'Will der Nutzer etwas erklärt haben ("erklär mir ...", "wie funktioniert ..."), rufe show_explanation mit einem fertigen Szenen-Skript auf. ' +
        "Stellt er währenddessen eine Frage dazu, rufe ZUERST get_player_state auf (der Player hält dabei an und du siehst, worum es gerade geht) " +
        "und beantworte sie dann mit insert_steps an der aktuellen Stelle. " +
        "Der Player spricht selbst: Wiederhole die Erklärung nicht im Chat, ein kurzer Satz genügt. Im Voice-Modus erst recht nicht, sonst reden zwei Stimmen gleichzeitig.",
    },
  );

  registerAppTool(
    server,
    "show_explanation",
    {
      title: "Erklärung zeigen",
      description:
        "Zeigt eine visuelle, gesprochene Erklärung im Chat. Zerlege das Thema in aufeinander aufbauende Schritte. Pro Schritt ein Gedanke. " +
        "Baue das Bild über die Schritte hinweg auf, statt alles auf einmal zu zeigen. Blende Dinge wieder aus, die nicht mehr gebraucht werden.\n\n" +
        "Benutze dies, wenn der Nutzer etwas erklärt haben möchte, das sich zeigen lässt: Abläufe, Zusammenhänge, Algorithmen, Formeln, Code. " +
        "Du schreibst das komplette Skript, der Player zeichnet und spricht. Meist sind 6-12 Schritte richtig.\n\n" +
        "Regeln für ein gutes Skript:\n" +
        "- Beginne bei dem, was der Nutzer schon kennt, und führe Fachwörter erst ein, wenn man sieht, was sie bezeichnen.\n" +
        "- say und Bild gehören zusammen: Zeige oder hebe in jedem Schritt genau das hervor, wovon say spricht.\n" +
        "- Höchstens etwa 6-8 Boxen gleichzeitig, Beschriftungen kurz.\n" +
        "- Eine Tabelle (table) nur für echte Vergleiche nach denselben Merkmalen, Wertetabellen oder Werte pro Durchlauf, nicht für Abläufe. Zeile für Zeile aufbauen und hervorheben, wovon say spricht.\n" +
        "- Symbole (icon) machen Boxen erkennbar; Farbtöne (tone) nur, wenn gut/schlecht/Vorsicht die Aussage ist.\n" +
        "- Ein Sequenzdiagramm (sequence) für Protokolle und Nachrichtenfolgen (HTTP, Handshake, Login); es wächst mit gleicher id um je eine Nachricht.\n" +
        "- Ein Funktionsgraph (plot) für Funktionen und Zusammenhänge; den Term im say-Text in Worten sagen.\n" +
        "- Optional ein Quiz (quiz) im letzten Schritt. Beginnt eine Nachricht des Nutzers mit \"Quiz:\", hat er falsch geantwortet: erkläre den Denkfehler mit insert_steps hinter dem Quiz-Schritt.\n" +
        "- Gleiche Sache, gleiche id über alle Schritte. Verweise nur auf Elemente, die im Bild sind.\n" +
        "- Die Richtung wechselt: alten Pfeil mit hide ausblenden, neuen mit eigener id zeigen.\n" +
        "- Für ein neues Thema ein neuer Aufruf; für Rückfragen zum laufenden Thema stattdessen insert_steps.\n" +
        "- Nach dem Aufruf im Chat höchstens ein kurzer Satz, der Player erklärt selbst.",
      inputSchema: { topic: lenient(TopicSchema), steps: lenient(StepsSchema) },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: PLAYER_URI } },
    },
    async (args): Promise<CallToolResult> => {
      const { value: scene, warnings } = cleanScene(args);
      if (!scene.steps.length) {
        return fail(`Daraus lässt sich keine Erklärung abspielen. Bitte korrigieren und erneut aufrufen:\n${limit([...strictIssues(StepsSchema, args.steps), ...warnings]).join("\n")}`);
      }
      scene.steps.forEach((_, i) => computeVisual(scene.steps, i, (w) => warnings.includes(w) || warnings.push(w)));
      const entry = store.create(scene, session);
      return text(
        [
          `Der Player zeigt jetzt "${scene.topic}" mit ${scene.steps.length} Schritten (${scene.steps.map((s) => s.id).join(", ")}). ${options.autoplay ? "Er beginnt sofort zu sprechen." : "Er startet, wenn der Nutzer auf Start drückt."}`,
          `playerId: ${entry.id}`,
          "Fragt der Nutzer zwischendurch nach: erst get_player_state, dann insert_steps, beide mit dieser playerId. Im Chat jetzt nichts wiederholen.",
          warnings.length ? `Übersprungen oder angepasst (beim nächsten Mal beachten):\n${limit(warnings).map((w) => `- ${w}`).join("\n")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        { structuredContent: { playerId: entry.id }, _meta: { playerId: entry.id } },
      );
    },
  );

  server.registerTool(
    "insert_steps",
    {
      title: "Schritte einschieben",
      description:
        "Schiebt zusätzliche Schritte mitten in die laufende Szene ein. Benutze dies, wenn der Nutzer zu einer bestimmten Stelle eine Frage stellt. " +
        "Gehe gezielt auf die Frage ein, in 1-3 Schritten, und knüpfe visuell an das an, was schon im Bild ist.\n\n" +
        "Rufe vorher get_player_state auf, um zu wissen, wo der Player steht und was im Bild ist. " +
        "Der Player springt sofort zur Antwort, spricht sie und macht danach genau dort weiter, wo er unterbrochen wurde. " +
        "Schreibe die Antwort nicht zusätzlich in den Chat, höchstens einen kurzen Satz.",
      inputSchema: {
        afterStepId: z
          .string()
          .describe('ID des Schritts, hinter dem eingeschoben wird. Normalerweise der aktuelle Schritt aus get_player_state, z. B. "s3".'),
        steps: lenient(InsertedStepsSchema),
        playerId: playerIdField,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: { ui: { visibility: ["model"] } },
    },
    async ({ afterStepId, steps, playerId }): Promise<CallToolResult> => {
      const entry = store.find(playerId, session);
      if (!entry) return fail("Es ist kein passender Player offen. Gib die playerId aus show_explanation an, oder zeige mit show_explanation eine neue Erklärung.");
      if (!entry.steps.some((s) => s.id === afterStepId)) {
        return fail(`Den Schritt "${afterStepId}" gibt es nicht. Vorhanden: ${entry.steps.map((s) => s.id).join(", ")}. Aktuell: ${entry.state?.currentStepId ?? "unbekannt"}.`);
      }
      const r = store.insert(entry, afterStepId, steps);
      if (!r.insertedIds.length) {
        return fail(`Daraus lässt sich nichts einschieben:\n${limit([...strictIssues(InsertedStepsSchema, steps), ...r.warnings]).join("\n")}`);
      }
      const warnings = [...r.warnings];
      r.steps.forEach((s, i) => {
        if (r.insertedIds.includes(s.id)) computeVisual(r.steps, i, (w) => warnings.includes(w) || warnings.push(w));
      });
      const last = r.steps.findIndex((s) => s.id === r.insertedIds.at(-1));
      const visible = computeVisual(r.steps, last).elements.map((e) => `${e.id} (${describeElement(e)})`);
      return text(
        [
          `Eingeschoben nach ${r.afterId}: ${r.insertedIds.join(", ")}. Der Player spielt sie jetzt und macht danach an der alten Stelle weiter.`,
          `Danach im Bild: ${visible.join("; ") || "nichts"}`,
          warnings.length ? `Übersprungen oder angepasst:\n${limit(warnings).map((w) => `- ${w}`).join("\n")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
  );

  server.registerTool(
    "get_player_state",
    {
      title: "Stand des Players",
      description:
        "Gibt zurück, bei welchem Schritt der Player gerade steht, was er gerade sagt und was im Bild sichtbar ist. " +
        'Rufe dies auf, sobald der Nutzer etwas zur laufenden Erklärung fragt ("was heißt das da?", "warte, warum?"), BEVOR du antwortest - ohne diesen Stand rätst du nur. ' +
        "Ein laufender Player hält dabei an, damit der Nutzer nichts verpasst. Nach insert_steps läuft er von selbst weiter.",
      inputSchema: { playerId: playerIdField },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { visibility: ["model"] } },
    },
    async ({ playerId }, extra): Promise<CallToolResult> => {
      const entry = store.find(playerId, session);
      if (!entry) return fail("Es ist kein passender Player offen. Gib die playerId aus show_explanation an, oder zeige mit show_explanation eine Erklärung.");
      if (entry.state?.status === "playing") {
        store.push(entry.id, { type: "pause_for_answer" });
        // Kurz auf den frischen Stand warten, sonst gilt der zuletzt gemeldete.
        await store.waitForReport(entry.id, 1500, extra.signal);
      }
      return text(describe(entry), {
        structuredContent: {
          playerId: entry.id,
          topic: entry.topic,
          connected: entry.reportedAt > 0,
          openQuestion: entry.openQuestion,
          state: entry.state,
        },
      });
    },
  );

  // ---- Nur für das Widget, für Claude unsichtbar ----
  const appOnly = { ui: { visibility: ["app" as const] } };

  registerAppTool(
    server,
    "report_player_state",
    {
      title: "Stand melden",
      description: "Nur für den Player: meldet die aktuelle Stelle.",
      inputSchema: {
        playerId: z.string().max(60),
        state: z.looseObject({ status: z.enum(["empty", "ready", "playing", "paused", "ended"]) }),
        question: z.string().max(600).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: appOnly,
    },
    async ({ playerId, state, question }): Promise<CallToolResult> => {
      store.report(playerId, sanitizeState(state), question);
      return text("ok", { structuredContent: { known: store.get(playerId) !== undefined } });
    },
  );

  registerAppTool(
    server,
    "poll_player_commands",
    {
      title: "Befehle abholen",
      description: "Nur für den Player: wartet kurz auf eingeschobene Schritte.",
      inputSchema: {
        playerId: z.string().max(60),
        since: z.number().int().min(0),
        waitMs: z.number().int().min(0).max(25_000).optional(),
        scene: z.unknown().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: appOnly,
    },
    async ({ playerId, since, waitMs, scene }, extra): Promise<CallToolResult> => {
      const known = store.get(playerId) ?? (scene !== undefined ? store.restore(playerId, scene) : null);
      if (!known) return text("unbekannt", { structuredContent: { known: false, commands: [], seq: 0 } });
      // Nach einem Neustart zählt der Server wieder ab 0.
      const from = since > store.lastSeq(playerId) ? 0 : since;
      const commands = await store.waitForCommand(playerId, from, waitMs ?? 0, extra.signal);
      return text("ok", { structuredContent: { known: true, commands, seq: store.lastSeq(playerId) } });
    },
  );

  registerAppResource(server, "Lernbegleiter-Player", PLAYER_URI, { description: "Spielt die Erklärung ab." }, async () => ({
    contents: [
      {
        uri: PLAYER_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: await readFile(new URL("./widget/index.html", import.meta.url), "utf8"),
        // Nur für wählbare Stimmen: Thorsten lädt Bibliothek (jsdelivr), Rechenkern (cdnjs) und Modell
        // (huggingface, leitet auf *.hf.co weiter); ElevenLabs spricht mit api.elevenlabs.io.
        // Die Systemstimme braucht nichts davon.
        _meta: {
          ui: {
            csp: {
              connectDomains: ["https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com", "https://huggingface.co", "https://*.hf.co", "https://api.elevenlabs.io"],
              resourceDomains: ["https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com"],
            },
            prefersBorder: true,
          },
        },
      },
    ],
  }));

  return server;
}

/** Der Stand kommt aus dem Browser und landet bei Claude: nur bekannte Felder, begrenzte Länge. */
function sanitizeState(raw: Record<string, unknown>): PlayerState {
  const s = (v: unknown, max = 600) => (typeof v === "string" ? v.slice(0, max) : "");
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
  const rec = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  return {
    status: raw.status as PlayerState["status"],
    topic: s(raw.topic, 200),
    currentStepId: typeof raw.currentStepId === "string" ? s(raw.currentStepId, 60) : null,
    stepIndex: n(raw.stepIndex),
    stepCount: n(raw.stepCount),
    say: s(raw.say, 1200),
    sentence: s(raw.sentence),
    note: s(raw.note, 80),
    visible: list(raw.visible, 60).map((v) => ({ id: s(rec(v).id, 60), type: s(rec(v).type, 10) as PlayerState["visible"][number]["type"], text: s(rec(v).text, 1200) })),
    highlighted: list(raw.highlighted, 40).map((v) => s(v, 60)),
    steps: list(raw.steps, 100).map((v) => ({ id: s(rec(v).id, 60), inserted: rec(v).inserted === true })),
    muted: raw.muted === true,
    volume: typeof raw.volume === "number" && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : 1,
    rate: raw.rate === 0.75 || raw.rate === 1.5 ? raw.rate : 1,
    waitingForAnswer: raw.waitingForAnswer === true,
    quiz: sanitizeQuiz(raw.quiz),
  };
}

function sanitizeQuiz(raw: unknown): PlayerState["quiz"] {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Record<string, unknown>;
  const options = Array.isArray(q.options) ? q.options.slice(0, 4).map((o) => (typeof o === "string" ? o.slice(0, 80) : "")) : [];
  const pick = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= options.length ? v : null);
  const answer = pick(q.answer);
  if (typeof q.stepId !== "string" || typeof q.question !== "string" || options.length < 2 || answer === null) return null;
  return { stepId: q.stepId.slice(0, 60), question: q.question.slice(0, 200), options, answer, chosen: pick(q.chosen) };
}
