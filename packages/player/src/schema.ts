/**
 * Das Szenen-Format als Zod-Schema. Die Beschreibungen sind für Claude geschrieben: Sie landen im
 * Eingabe-Schema der Werkzeuge und sind die einzige Anleitung, die das Modell bekommt.
 */
import * as z from "zod";
import { MAX_NOTE, MAX_STEPS, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, MIN_STEPS } from "./model.js";

const elementId = (beispiel: string) =>
  z
    .string()
    .min(1)
    .max(40)
    .describe(
      `Kurze ID dieses Elements, z. B. "${beispiel}". Eindeutig über ALLE Elemente der Szene. ` +
        "Unter dieser ID sprechen spätere Schritte das Element an (hide, highlight, from, to, near). " +
        "Eine schon sichtbare ID erneut zu zeigen ändert das vorhandene Element, statt ein zweites anzulegen.",
    );

export const BoxSchema = z
  .object({
    type: z.literal("box"),
    id: elementId("browser"),
    label: z.string().min(1).max(60).describe('Beschriftung in der Box, 1-4 Wörter, z. B. "Browser" oder "5".'),
    group: z
      .string()
      .min(1)
      .max(40)
      .optional()
      .describe(
        "Optional: Name eines gemeinsamen Rahmens. Boxen mit demselben group-Wert stehen zusammen in einem Rahmen mit diesem Titel. " +
          "Für Listen und Arrays: alle Zellen in dieselbe Gruppe, in der gewünschten Reihenfolge; sie erscheinen nebeneinander. " +
          "Zum TAUSCHEN zweier Zellen beide Boxen im selben Schritt erneut zeigen, in der NEUEN Reihenfolge - sie wandern dann sichtbar auf den Platz der jeweils anderen.",
      ),
  })
  .describe("Ein Baustein: ein Ding, ein Beteiligter, ein Zustand, eine Array-Zelle. Wird automatisch platziert.");

export const ArrowSchema = z
  .object({
    type: z.literal("arrow"),
    id: elementId("anfrage"),
    from: z.string().min(1).describe("ID der Box (oder Name der Gruppe), bei der der Pfeil beginnt. Muss schon im Bild sein oder im selben Schritt gezeigt werden."),
    to: z.string().min(1).describe("ID der Box (oder Name der Gruppe), auf die der Pfeil zeigt. Muss schon im Bild sein oder im selben Schritt gezeigt werden."),
    label: z.string().max(40).optional().describe('Optional: was über den Pfeil läuft, höchstens ein paar Wörter, z. B. "GET /index.html".'),
  })
  .describe("Ein Pfeil zwischen zwei Boxen: eine Nachricht, ein Ablauf, eine Beziehung. Verschwindet automatisch, wenn eine der Boxen verschwindet.");

export const LabelSchema = z
  .object({
    type: z.literal("label"),
    id: elementId("hinweis1"),
    text: z.string().min(1).max(80).describe('Kurzer Zusatztext, höchstens etwa 8 Wörter, z. B. "wartet auf Antwort".'),
    near: z.string().min(1).describe("ID des Elements, neben dem der Text steht. Muss im Bild sein."),
  })
  .describe("Ein kurzer Zusatztext direkt an einem anderen Element. Für Randbemerkungen, nicht für ganze Sätze.");

export const FormulaSchema = z
  .object({
    type: z.literal("formula"),
    id: elementId("satz"),
    latex: z.string().min(1).max(400).describe("Eine Formel in LaTeX ohne Dollarzeichen, KaTeX-Umfang, z. B. \"a^2 + b^2 = c^2\". Backslashes im JSON verdoppeln: \"\\\\frac{1}{2}\"."),
  })
  .describe("Eine mathematische Formel. Im say-Text trotzdem in Worten aussprechen.");

export const CodeSchema = z
  .object({
    type: z.literal("code"),
    id: elementId("code1"),
    lang: z.string().max(20).describe('Name der Sprache, z. B. "python", "javascript", "http".'),
    text: z.string().min(1).max(1200).describe("Der Code mit echten Zeilenumbrüchen, höchstens 14 kurze Zeilen. Nur das Wesentliche."),
    highlightLines: z
      .array(z.number().int().min(1))
      .max(14)
      .optional()
      .describe("Optional: hervorgehobene Zeilen, ab 1 gezählt. Um später andere Zeilen zu markieren, dasselbe Code-Element mit gleicher id erneut zeigen."),
  })
  .describe("Ein kurzes Stück Code oder Rohtext (z. B. eine HTTP-Nachricht).");

const position = (was: string) => z.number().int().min(1).describe(`${was}, ab 1 gezählt.`);

export const TableSchema = z
  .object({
    type: z.literal("table"),
    id: elementId("vergleich"),
    columns: z
      .array(z.string().max(40).describe('Überschrift einer Spalte, 1-3 Wörter. Die erste darf leer sein (""), wenn darunter die Zeilennamen stehen.'))
      .min(2)
      .max(MAX_TABLE_COLUMNS)
      .describe(`Die Kopfzeile: 2-${MAX_TABLE_COLUMNS} Spaltenüberschriften, z. B. ["", "TCP", "UDP"].`),
    rows: z
      .array(
        z
          .array(z.string().max(60).describe("Inhalt einer Zelle: ein Wert oder höchstens etwa 5 Wörter, keine Sätze."))
          .describe("Eine Zeile, genau so viele Zellen wie columns, in derselben Reihenfolge."),
      )
      .min(1)
      .max(MAX_TABLE_ROWS)
      .describe(
        `1-${MAX_TABLE_ROWS} Zeilen, z. B. [["Verbindung", "ja", "nein"], ["Reihenfolge", "garantiert", "egal"]]. ` +
          "Die Tabelle wächst Zeile für Zeile, wenn du dieselbe Tabelle (gleiche id) in späteren Schritten mit mehr Zeilen erneut zeigst.",
      ),
    highlightRows: z.array(position("Nummer einer Zeile ohne Kopfzeile")).max(MAX_TABLE_ROWS).optional().describe("Optional: hervorgehobene Zeilen, ab 1 gezählt, die Kopfzeile zählt nicht mit."),
    highlightColumns: z.array(position("Nummer einer Spalte")).max(MAX_TABLE_COLUMNS).optional().describe("Optional: hervorgehobene Spalten, ab 1 gezählt."),
    highlightCells: z
      .array(z.tuple([position("Zeile"), position("Spalte")]).describe("Eine Zelle als [Zeile, Spalte]."))
      .max(12)
      .optional()
      .describe(
        "Optional: einzelne hervorgehobene Zellen als [Zeile, Spalte], z. B. [[2, 3]]. " +
          "Um später anderes zu markieren, dieselbe Tabelle mit gleicher id und neuen highlight-Feldern erneut zeigen.",
      ),
  })
  .describe(
    "Eine kleine Tabelle. NUR wenn Zeilen und Spalten die Sache wirklich klarer machen: ein Vergleich mehrerer Dinge nach denselben Merkmalen, " +
      "eine Wertetabelle, ein Zustand pro Durchlauf. Für Abläufe, Beziehungen und Aufbau stattdessen Boxen und Pfeile. Höchstens eine Tabelle gleichzeitig im Bild.",
  );

export const ElementSchema = z
  .discriminatedUnion("type", [BoxSchema, ArrowSchema, LabelSchema, FormulaSchema, CodeSchema, TableSchema])
  .describe('Genau eines von: box, arrow, label, formula, code, table. Andere Typen gibt es nicht. Koordinaten, Farben und Größen gibt es nicht - das Layout macht der Player.');

const EXAMPLE_STEPS = [
  {
    id: "s1",
    say: "Stell dir vor, du tippst eine Adresse in deinen Browser. Auf der anderen Seite wartet ein Server.",
    show: [
      { type: "box", id: "browser", label: "Browser" },
      { type: "box", id: "server", label: "Server" },
    ],
    note: "Zwei Beteiligte",
  },
  {
    id: "s2",
    say: "Der Browser schickt jetzt eine Anfrage los. Er bittet um die Startseite.",
    show: [{ type: "arrow", id: "anfrage", from: "browser", to: "server", label: "GET /index.html" }],
    highlight: ["anfrage"],
  },
  {
    id: "s3",
    say: "Der Server sucht die Seite heraus. Das dauert meist nur ein paar Millisekunden.",
    show: [{ type: "label", id: "sucht", text: "sucht index.html", near: "server" }],
    highlight: ["server"],
  },
  {
    id: "s4",
    say: "Dann kommt die Antwort zurück. Zweihundert heißt: alles in Ordnung.",
    hide: ["anfrage", "sucht"],
    show: [{ type: "arrow", id: "antwort", from: "server", to: "browser", label: "200 OK" }],
    highlight: ["antwort"],
    note: "200 = alles in Ordnung",
  },
];

const EXAMPLE_INSERT = [
  {
    id: "q1",
    say: "Gute Frage. GET ist einfach das englische Wort für holen. Der Browser sagt damit: Gib mir bitte diese Seite.",
    show: [{ type: "label", id: "get-erklaert", text: "GET = bitte hol mir das", near: "anfrage" }],
    highlight: ["anfrage"],
  },
  {
    id: "q2",
    say: "Das Gegenstück ist POST. Damit schickt der Browser selbst etwas hin, zum Beispiel ein ausgefülltes Formular. Zurück zu unserer Anfrage.",
    hide: ["get-erklaert"],
    note: "GET holt, POST schickt",
  },
];

export const StepSchema = z
  .object({
    id: z.string().min(1).max(20).describe('Kurze, eindeutige ID des Schritts, z. B. "s1", "s2". Bei Rückfragen "q1", "q2".'),
    say: z
      .string()
      .min(1)
      .max(600)
      .describe(
        "Wird laut vorgelesen, in der Sprache des Nutzers. 1-3 kurze Sätze, wie ein guter Lehrer sie spricht. " +
          "Gesprochene Sprache: keine Stichpunkte, keine Sonderzeichen, kein Markdown, keine Formeln, kein Code, keine Emojis. " +
          'Zahlen und Zeichen so, wie man sie spricht ("a Quadrat plus b Quadrat").',
      ),
    show: z
      .array(ElementSchema)
      .max(8)
      .optional()
      .describe("Elemente, die in diesem Schritt NEU erscheinen (oder mit gleicher id geändert werden). Meist 1-3. Alles Frühere bleibt stehen, bis es mit hide verschwindet."),
    hide: z
      .array(z.string())
      .optional()
      .describe("IDs von Elementen, die verschwinden. Räum auf: Pfeile und Labels, um die es nicht mehr geht, hier ausblenden. Höchstens etwa 8 Boxen gleichzeitig im Bild."),
    highlight: z
      .array(z.string())
      .optional()
      .describe("IDs von sichtbaren Elementen, auf die sich say gerade bezieht. Gilt nur für diesen Schritt. Meist genau 1-2, damit der Blick geführt wird."),
    note: z
      .string()
      .max(MAX_NOTE)
      .optional()
      .describe(`Optional: Merksatz unten im Bild, höchstens ${MAX_NOTE} Zeichen. Gilt nur für diesen Schritt.`),
  })
  .describe("Ein Schritt der Erklärung: ein Gedanke, gesprochen und gleichzeitig gezeigt.");

export const TopicSchema = z.string().min(1).max(80).describe('Titel der Erklärung, z. B. "Wie ein HTTP-Request abläuft".');

export const StepsSchema = z
  .array(StepSchema)
  .min(MIN_STEPS)
  .max(MAX_STEPS)
  .describe(
    `Die Schritte in Reihenfolge, mindestens ${MIN_STEPS}, höchstens ${MAX_STEPS}. Baue das Bild nach und nach auf: ` +
      "Schritt 1 zeigt nur das Nötigste, jeder weitere fügt wenig hinzu und blendet Erledigtes aus.",
  )
  .meta({ examples: [EXAMPLE_STEPS] });

export const InsertedStepsSchema = z
  .array(StepSchema)
  .min(1)
  .max(6)
  .describe(
    "1-3 Schritte (höchstens 6), die nur die Frage beantworten. Alles, was im Bild ist, steht weiter zur Verfügung und kann über seine ID angesprochen werden. " +
      "Blende im letzten eingeschobenen Schritt alles wieder aus, was du nur für die Antwort gezeigt hast - und nichts, was die weitere Erklärung noch braucht.",
  )
  .meta({ examples: [EXAMPLE_INSERT] });

export const SceneSchema = z.object({ topic: TopicSchema, steps: StepsSchema });

type Json = Record<string, unknown>;

/** JSON-Schema für das Werkzeug-Eingabefeld (ohne $schema-Kopf). */
export function toJsonSchema(schema: z.ZodType): Json {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { io: "input", target: "draft-7" }) as Json;
  return rest;
}

/** Lesbare Hinweise, was an einer Szene nicht dem strengen Format entspricht. */
export function strictIssues(schema: z.ZodType, value: unknown): string[] {
  const r = schema.safeParse(value);
  if (r.success) return [];
  return r.error.issues.map((i) => `${i.path.join(".") || "(Wurzel)"}: ${i.message}`);
}
