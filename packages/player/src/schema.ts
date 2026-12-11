/**
 * Das Szenen-Format als Zod-Schema. Die Beschreibungen sind für Claude geschrieben: Sie landen im
 * Eingabe-Schema der Werkzeuge und sind die einzige Anleitung, die das Modell bekommt.
 */
import * as z from "zod";
import { ICON_NAMES, MAX_CURVES, MAX_MESSAGES, MAX_NOTE, MAX_PARTICIPANTS, MAX_POINTS, MAX_QUIZ_OPTIONS, MAX_STEPS, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, MIN_STEPS, TONES } from "./model.js";

const IconSchema = z
  .enum(ICON_NAMES as [string, ...string[]])
  .describe("Optional: ein Symbol aus dieser festen Liste. Nur, wenn es das Ding sofort erkennbar macht; nicht jede Box braucht eins.");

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
    icon: IconSchema.optional(),
    tone: z
      .enum(TONES as [string, ...string[]])
      .optional()
      .describe(
        'Optional: Bedeutung der Box, der Player färbt sie passend. "good" = richtig, sicher, erwünscht; "bad" = falsch, Fehler, Gefahr; ' +
          '"warn" = Vorsicht, Engpass, langsam; "info" = neutraler Hinweis. Sparsam: nur, wenn die Bewertung selbst die Aussage ist. Um sie zu ändern, die Box mit gleicher id erneut zeigen.',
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

export const SequenceSchema = z
  .object({
    type: z.literal("sequence"),
    id: elementId("ablauf"),
    participants: z
      .array(
        z.object({
          id: z.string().min(1).max(40).describe('Kurze ID, z. B. "client". Nachrichten sprechen den Beteiligten darüber an.'),
          label: z.string().min(1).max(30).describe('Name, 1-2 Wörter, z. B. "Browser".'),
          icon: IconSchema.optional(),
        }),
      )
      .min(2)
      .max(MAX_PARTICIPANTS)
      .describe(`2-${MAX_PARTICIPANTS} Beteiligte, von links nach rechts.`),
    messages: z
      .array(
        z.object({
          from: z.string().min(1).describe("ID des Absenders (aus participants)."),
          to: z.string().min(1).describe("ID des Empfängers. Gleich from: etwas, das der Beteiligte bei sich selbst tut."),
          label: z.string().max(40).describe('Was geschickt wird, höchstens ein paar Wörter, z. B. "SYN" oder "GET /".'),
          reply: z.boolean().optional().describe("Optional: true für eine Antwort, wird gestrichelt gezeichnet."),
        }),
      )
      .max(MAX_MESSAGES)
      .describe(
        `Die Nachrichten in zeitlicher Reihenfolge, von oben nach unten, höchstens ${MAX_MESSAGES}. ` +
          "Das Diagramm WÄCHST: Zeige es zuerst mit wenigen (oder keinen) Nachrichten und in späteren Schritten mit gleicher id und der um 1-2 Nachrichten verlängerten Liste. " +
          "Die bisherigen Nachrichten immer mit aufführen, sonst verschwinden sie.",
      ),
    highlightMessages: z.array(position("Nummer einer Nachricht")).max(MAX_MESSAGES).optional().describe("Optional: hervorgehobene Nachrichten, ab 1 gezählt."),
  })
  .describe(
    "Ein Sequenzdiagramm: Beteiligte oben, Zeitachse nach unten, Nachrichten als Pfeile in zeitlicher Reihenfolge. " +
      "Für Protokolle und Abläufe, bei denen die REIHENFOLGE von Nachrichten die Sache ist: HTTP, TCP-Handshake, Login, DNS, Bestellung. Nicht zusätzlich Boxen und Pfeile für dieselben Beteiligten.",
  );

export const PlotSchema = z
  .object({
    type: z.literal("plot"),
    id: elementId("graph"),
    x: z.tuple([z.number(), z.number()]).describe("Sichtbarer Bereich der x-Achse [von, bis], z. B. [-3, 3]."),
    y: z.tuple([z.number(), z.number()]).optional().describe("Optional: Bereich der y-Achse [von, bis]. Ohne Angabe passend gewählt."),
    curves: z
      .array(
        z.object({
          fn: z
            .string()
            .min(1)
            .max(120)
            .describe('Funktionsterm in x, z. B. "x^2 - 2", "2*sin(x)", "sqrt(x)", "e^(-x)". Erlaubt: Zahlen, x, pi, e, + - * / ^, Klammern, sin cos tan sqrt abs ln log exp.'),
          label: z.string().max(30).optional().describe('Optional: Name der Kurve, z. B. "f(x) = x²".'),
        }),
      )
      .min(1)
      .max(MAX_CURVES)
      .describe(`1-${MAX_CURVES} Kurven. Für einen Vergleich denselben Graphen (gleiche id) später mit einer weiteren Kurve erneut zeigen; die neue wird dazugezeichnet.`),
    points: z
      .array(
        z.object({
          x: z.number().describe("x-Wert des Punkts."),
          y: z.number().optional().describe("Optional: y-Wert. Ohne Angabe liegt der Punkt auf der Kurve."),
          label: z.string().max(30).optional().describe('Optional: kurze Beschriftung, z. B. "Nullstelle".'),
          curve: z.number().int().min(1).max(MAX_CURVES).optional().describe("Optional: auf welcher Kurve (ab 1), Vorgabe 1."),
        }),
      )
      .max(MAX_POINTS)
      .optional()
      .describe(`Optional: höchstens ${MAX_POINTS} markierte Punkte (Nullstellen, Schnittpunkte, Hoch- und Tiefpunkte).`),
  })
  .describe(
    "Ein Funktionsgraph mit Achsen; die Kurve zeichnet sich sichtbar. Für Funktionen, Wachstum, Zusammenhänge zweier Größen. " +
      "Die Formel trotzdem im say-Text in Worten sagen.",
  );

export const ElementSchema = z
  .discriminatedUnion("type", [BoxSchema, ArrowSchema, LabelSchema, FormulaSchema, CodeSchema, TableSchema, SequenceSchema, PlotSchema])
  .describe(
    "Genau eines von: box, arrow, label, formula, code, table, sequence, plot. Andere Typen gibt es nicht. Koordinaten, Farben und Größen gibt es nicht - das Layout macht der Player.",
  );

export const QuizSchema = z
  .object({
    question: z.string().min(1).max(160).describe('Die Frage, kurz und eindeutig, z. B. "Was schickt der Server nach dem SYN?".'),
    options: z
      .array(z.string().min(1).max(60).describe("Eine Antwort, höchstens ein paar Wörter."))
      .min(2)
      .max(MAX_QUIZ_OPTIONS)
      .describe(`2-${MAX_QUIZ_OPTIONS} Antworten. Genau eine ist richtig, die anderen sind typische Denkfehler.`),
    answer: z.number().int().min(1).max(MAX_QUIZ_OPTIONS).describe("Nummer der richtigen Antwort, ab 1 gezählt."),
    explain: z.string().max(200).optional().describe("Optional: ein Satz, warum die richtige Antwort stimmt. Erscheint nach der Antwort."),
  })
  .describe(
    "Optional: eine Verständnisfrage. Der Player liest say vor, stellt dann die Frage und wartet, bis der Lernende eine Antwort anklickt. " +
      "Bei einer falschen Antwort bekommst du eine Rückfrage und erklärst mit insert_steps. Höchstens 1-2 Quizfragen pro Szene, am besten im vorletzten oder letzten Schritt. " +
      "Der say-Text dieses Schritts kündigt die Frage an, liest aber die Antworten nicht vor.",
  );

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
    quiz: QuizSchema.optional(),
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
