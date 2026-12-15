/**
 * Das Szenen-Format als Zod-Schema. Die Beschreibungen sind für Claude geschrieben: Sie landen im
 * Eingabe-Schema der Werkzeuge und sind die einzige Anleitung, die das Modell bekommt.
 */
import * as z from "zod";
import { PARAM_NAMES } from "./mathexpr.js";
import { ANIM_VERBS, CANVAS_H, CANVAS_W, COLOR_NAMES, EASES, ENTERS, MAX_ANIMS, MAX_CHILDREN, MAX_DRAW, MAX_POINTS_PATH, ICON_NAMES, MAX_CURVES, MAX_MESSAGES, MAX_NOTE, MAX_PARTICIPANTS, MAX_POINTS, MAX_QUIZ_OPTIONS, MAX_STEPS, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, MIN_STEPS, TONES } from "./model.js";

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

const EXAMPLE_STEPS_CLASSIC = [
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


/** Das alte Format (automatisches Layout). Claude bekommt es nicht mehr; gespeicherte Szenen spielen weiter. */
export const ClassicStepSchema = z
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
  .describe("Ein Schritt der Erklärung im alten Format: ein Gedanke, gesprochen und gleichzeitig gezeigt.");

export const ClassicStepsSchema = z.array(ClassicStepSchema).min(MIN_STEPS).max(MAX_STEPS).meta({ examples: [EXAMPLE_STEPS_CLASSIC] });

// ---------------------------------------------------------------- Zeichenfläche (das aktuelle Format)

const Num = (d: string) => z.number().describe(d);
/** Ein Punkt [x, y]. Als Array statt Tupel: im JSON-Schema viel kürzer. */
const PointXY = z.array(z.number()).length(2);
const ShapeId = z.string();
const Color = z.string().max(20);

/** Was alle Formen kennen. Erklärt wird es einmal, in der Beschreibung von ShapeSchema (spart viel Platz im Werkzeug-Schema). */
const look = {
  color: Color.optional(),
  fill: z.enum(["none", "light", "solid"]).optional(),
  stroke: z.number().optional(),
  dash: z.boolean().optional(),
  opacity: z.number().optional(),
  rotate: z.number().optional(),
  scale: z.number().optional(),
  pivot: PointXY.optional(),
  enter: z.enum(ENTERS as unknown as [string, ...string[]]).optional(),
  at: z.number().optional(),
  sentence: z.number().optional(),
};
const inAxes = { in: z.string().optional() };
const label = (d: string) => ({ text: z.string().max(160).optional().describe(d), textSize: z.number().optional() });
const End = z.union([PointXY, z.string()]).describe("[x, y] oder die ID einer Form: dann sitzt das Ende an deren Rand und wandert mit.");

const COMMON =
  `Jede Form hat type und id (kurz, eindeutig in der ganzen Szene; dieselbe id später erneut zeichnen verwandelt die Form weich in die neue Fassung). ` +
  `Für alle Formen optional: color (${COLOR_NAMES.join(", ")} oder "#rrggbb"; Namen passen sich hellem und dunklem Design an; ` +
  "Bedeutung: green = richtig, red = falsch, orange = gerade betrachtet, gray = erledigt; gleiche Sache, gleiche Farbe), " +
  'fill ("light" zart gefüllt = Vorgabe bei rect/circle/ellipse/polygon, "solid" kräftig mit heller Schrift, "none"), stroke (Linienstärke, Vorgabe 2), dash (gestrichelt), ' +
  "opacity (0-1), rotate (Grad im Uhrzeigersinn um die Mitte bzw. pivot), scale, pivot ([x, y]; bei group relativ zu deren x, y), " +
  'enter (wie sie erscheint: "fade" Vorgabe, "draw" zeichnet den Umriss = Vorgabe bei Linien und Kurven, "grow", "pop", "none"), ' +
  "sentence (erscheint, wenn dieser Satz von say beginnt, ab 1), at (Sekunden danach). Ohne at erscheinen die neuen Formen eines Satzes kurz nacheinander. " +
  "in: ID eines Koordinatensystems (axes), dann sind x, y bzw. Punkte in dessen Einheiten. Texte in Formen: text (umbrechend, wird bei Bedarf kleiner), textSize (Vorgabe 20, an Linien 17, nicht unter 16).";

const RectShape = z
  .object({ type: z.literal("rect"), id: ShapeId, x: Num("Linke Kante."), y: Num("Obere Kante."), w: Num("Breite."), h: Num("Höhe."), r: z.number().min(0).optional().describe("Eckenradius, Vorgabe 10."), ...label("Text in der Mitte; bricht um und wird kleiner, wenn er nicht passt. 1-5 Wörter."), ...look, ...inAxes })
  .describe("Rechteck: Kasten, Speicherzelle, Paket, Bauteil, Balken.");
const CircleShape = z
  .object({ type: z.literal("circle"), id: ShapeId, x: Num("Mittelpunkt x."), y: Num("Mittelpunkt y."), r: Num("Radius."), ...label("Text in der Mitte, kurz."), ...look, ...inAxes })
  .describe("Kreis: Knoten, Teilchen, Atom, Planet, Zustand.");
const EllipseShape = z
  .object({ type: z.literal("ellipse"), id: ShapeId, x: Num("Mittelpunkt x."), y: Num("Mittelpunkt y."), rx: Num("Halbachse waagerecht."), ry: Num("Halbachse senkrecht."), ...label("Text in der Mitte, kurz."), ...look, ...inAxes })
  .describe("Ellipse: Wolke, Bahn, Zelle, Menge.");
const LineShape = z
  .object({
    type: z.literal("line"),
    id: ShapeId,
    from: End,
    to: End,
    arrow: z.enum(["none", "end", "start", "both"]).optional().describe('Pfeilspitzen: "end" = Pfeil, "both" = Doppelpfeil, Vorgabe "none".'),
    bend: z.number().min(-1.5).max(1.5).optional().describe("Krümmung: 0 gerade, 0.3 sanfter Bogen nach links (in Laufrichtung), negativ nach rechts. Gut für Hin- und Rückweg zwischen denselben Formen."),
    ...label("Beschriftung an der Mitte der Linie, wenige Wörter."),
    ...look,
    ...inAxes,
  })
  .describe("Linie oder Pfeil. Mit IDs als Enden verbindet sie Formen und folgt ihnen bei jeder Bewegung. Verschwindet automatisch mit ihren Formen.");
const PathShape = z
  .object({
    type: z.literal("path"),
    id: ShapeId,
    points: z.array(PointXY).min(2).max(MAX_POINTS_PATH).describe("Punkte [[x, y], ...] in Reihenfolge."),
    closed: z.boolean().optional().describe("Zum Anfang zurück schließen."),
    smooth: z.boolean().optional().describe("Weich durch die Punkte statt mit Ecken (Fluss, Weg, Welle)."),
    arrow: z.enum(["none", "end", "start", "both"]).optional().describe("Pfeilspitzen an offenen Wegen."),
    ...look,
    ...inAxes,
  })
  .describe("Linienzug durch Punkte: Weg, Umriss, Fluss, Leitung. Auch als Bahn für along.");
const PolygonShape = z
  .object({ type: z.literal("polygon"), id: ShapeId, points: z.array(PointXY).min(3).max(60).describe("Eckpunkte [[x, y], ...]."), ...label("Text in der Mitte, kurz."), ...look, ...inAxes })
  .describe("Vieleck: Dreieck, Fläche, Berg, Prisma.");
const ArcShape = z
  .object({
    type: z.literal("arc"),
    id: ShapeId,
    x: Num("Mittelpunkt x (Scheitel des Winkels)."),
    y: Num("Mittelpunkt y."),
    r: Num("Radius."),
    start: Num("Anfangswinkel in Grad, mathematisch: 0 = nach rechts, 90 = nach oben, gegen den Uhrzeigersinn."),
    end: Num("Endwinkel in Grad, gleiche Zählung. Der Bogen läuft von start nach end."),
    ...label('Beschriftung außen an der Bogenmitte, z. B. "α".'),
    ...look,
    ...inAxes,
  })
  .describe('Kreisbogen oder Winkel. Mit fill "light" ein Winkelsektor (Winkelmarkierung), mit fill "none" nur der Bogen.');
const TextShape = z
  .object({
    type: z.literal("text"),
    id: ShapeId,
    x: Num("Ankerpunkt x (bei align center die Mitte)."),
    y: Num("Mitte der Zeile(n) in y."),
    text: z.string().min(1).max(160).describe('Der Text. Mit value: "{}" steht für die Zahl, z. B. "Schritte: {}".'),
    size: z.number().min(10).max(72).optional().describe("Schriftgröße, Vorgabe 22. Überschrift 26-30, Beschriftung 18-20. Nicht unter 16."),
    align: z.enum(["left", "center", "right"]).optional().describe("Ausrichtung am Ankerpunkt, Vorgabe center."),
    bold: z.boolean().optional().describe("Fett."),
    w: z.number().min(40).optional().describe("Optional: maximale Breite, dann bricht der Text um."),
    value: z.number().optional().describe("Optional: eine Zahl, die angezeigt wird und mit animate count hoch- oder herunterzählen kann."),
    decimals: z.number().int().min(0).max(4).optional().describe("Nachkommastellen für value."),
    color: Color.optional(),
    ...{ opacity: look.opacity, rotate: look.rotate, scale: look.scale, enter: look.enter, at: look.at, sentence: look.sentence },
    ...inAxes,
  })
  .describe("Freier Text: Überschrift, Beschriftung, Wert, Zähler.");
const MathShape = z
  .object({
    type: z.literal("math"),
    id: ShapeId,
    x: Num("Mitte x."),
    y: Num("Mitte y."),
    latex: z.string().min(1).max(400).describe('Formel in LaTeX ohne Dollarzeichen, z. B. "a^2 + b^2 = c^2". Backslashes im JSON verdoppeln: "\\\\frac{1}{2}".'),
    size: z.number().min(12).max(60).optional().describe("Schriftgröße, Vorgabe 26."),
    color: Color.optional(),
    ...{ opacity: look.opacity, rotate: look.rotate, scale: look.scale, enter: look.enter, at: look.at, sentence: look.sentence },
  })
  .describe("Eine Formel. Im say-Text trotzdem in Worten sagen.");
const IconShape = z
  .object({
    type: z.literal("icon"),
    id: ShapeId,
    x: Num("Mitte x."),
    y: Num("Mitte y."),
    name: z.enum(ICON_NAMES as [string, ...string[]]).describe("Ein Symbol aus dieser festen Liste."),
    size: z.number().min(16).max(200).optional().describe("Größe, Vorgabe 48."),
    ...look,
  })
  .describe("Ein Symbol (Server, Datenbank, Person, Datei, Schloss ...), daneben meist ein text als Name.");
const CodeShape = z
  .object({
    type: z.literal("code"),
    id: ShapeId,
    x: Num("Linke Kante."),
    y: Num("Obere Kante."),
    text: z.string().min(1).max(1200).describe("Der Code mit echten Zeilenumbrüchen, höchstens 12 kurze Zeilen."),
    lang: z.string().max(20).optional().describe('Sprache, z. B. "python".'),
    size: z.number().min(11).max(28).optional().describe("Schriftgröße, Vorgabe 16. Eine Zeile ist etwa 0,6 × size breit pro Zeichen, 1,5 × size hoch."),
    highlightLines: z.array(z.number().int().min(1)).max(12).optional().describe("Hervorgehobene Zeilen ab 1. Mit change wandert die Markierung (z. B. Zeile für Zeile durch eine Schleife)."),
    ...{ color: look.color, opacity: look.opacity, enter: look.enter, at: look.at, sentence: look.sentence },
  })
  .describe("Ein Stück Code oder Rohtext.");
const TableShape = z
  .object({
    type: z.literal("table"),
    id: ShapeId,
    x: Num("Linke Kante."),
    y: Num("Obere Kante."),
    columns: z.array(z.string().max(40)).max(8).describe("Spaltenüberschriften."),
    rows: z.array(z.array(z.string().max(60))).max(12).describe("Zeilen, je so viele Zellen wie Spalten. Zeile für Zeile wachsen lassen: dieselbe Tabelle später mit mehr Zeilen erneut zeichnen."),
    size: z.number().min(12).max(28).optional().describe("Schriftgröße, Vorgabe 17. Eine Zeile ist 2 × size hoch."),
    highlightRows: z.array(z.number().int().min(1)).optional().describe("Hervorgehobene Zeilen ab 1 (ohne Kopfzeile)."),
    highlightColumns: z.array(z.number().int().min(1)).optional().describe("Hervorgehobene Spalten ab 1."),
    highlightCells: z.array(PointXY).optional().describe("Einzelne Zellen als [Zeile, Spalte]."),
    ...{ color: look.color, opacity: look.opacity, enter: look.enter, at: look.at, sentence: look.sentence },
  })
  .describe("Eine kleine Tabelle: Vergleich, Wertetabelle, Zustand pro Durchlauf.");
const AxesShape = z
  .object({
    type: z.literal("axes"),
    id: ShapeId,
    x: Num("Linke Kante des Diagrammbereichs."),
    y: Num("Obere Kante."),
    w: Num("Breite."),
    h: Num("Höhe."),
    xRange: PointXY.describe("Werte der x-Achse [von, bis]."),
    yRange: PointXY.describe("Werte der y-Achse [von, bis]."),
    grid: z.boolean().optional().describe("Gitterlinien."),
    xLabel: z.string().max(20).optional().describe('Name der x-Achse, z. B. "t in s".'),
    yLabel: z.string().max(20).optional().describe("Name der y-Achse."),
    hidden: z.boolean().optional().describe("Nur als Maßstab benutzen, nichts zeichnen (z. B. für Physik in Metern)."),
    ...{ color: look.color, opacity: look.opacity, enter: look.enter, at: look.at, sentence: look.sentence },
  })
  .describe("Ein Koordinatensystem mit beschrifteten Achsen. Kurven, Punkte und andere Formen mit in: <id> stehen dann in seinen Einheiten.");
const CurveShape = z
  .object({
    type: z.literal("curve"),
    id: ShapeId,
    in: z.string().describe("ID des Koordinatensystems (axes)."),
    fn: z
      .string()
      .min(1)
      .max(160)
      .describe(
        'Funktionsterm in x, z. B. "x^2 - 2", "2*sin(x)", "a*(x-d)^2+c". Erlaubt: Zahlen, x, pi, e, + - * / ^, Klammern, sin cos tan sqrt abs ln log exp ' +
          `und Parameter aus params (Namen: ${PARAM_NAMES.join(", ")}).`,
      ),
    params: z.record(z.string(), z.number()).optional().describe('Parameter mit Startwerten, z. B. {"a": 1, "d": 0}. Mit animate change {"params": {"a": 2}} verformt sich die Kurve sichtbar.'),
    domain: PointXY.optional().describe("Nur in diesem x-Bereich zeichnen."),
    ...label("Name an der Kurve, z. B. \"f(x)\"."),
    ...{ color: look.color, stroke: look.stroke, dash: look.dash, opacity: look.opacity, enter: look.enter, at: look.at, sentence: look.sentence },
  })
  .describe("Ein Funktionsgraph in einem Koordinatensystem; zeichnet sich beim Erscheinen.");
const PointShape = z
  .object({
    type: z.literal("point"),
    id: ShapeId,
    x: Num("x (mit in oder on in Einheiten des Koordinatensystems)."),
    y: Num("y (bei on egal, er sitzt auf der Kurve)."),
    on: z.string().optional().describe("Optional: ID einer Kurve. Der Punkt sitzt bei x auf ihr; animate change {\"x\": 3} lässt ihn entlang der Kurve wandern."),
    r: z.number().min(1).max(40).optional().describe("Radius, Vorgabe 6."),
    labelPos: z.enum(["top", "bottom", "left", "right", "top-right", "top-left", "bottom-right", "bottom-left"]).optional().describe("Wo die Beschriftung steht, Vorgabe top-right."),
    ...label("Beschriftung neben dem Punkt, z. B. \"P\" oder \"Nullstelle\"."),
    ...look,
    ...inAxes,
  })
  .describe("Ein markierter Punkt.");
const SpringShape = z
  .object({
    type: z.literal("spring"),
    id: ShapeId,
    from: End,
    to: End,
    coils: z.number().int().min(2).max(40).optional().describe("Windungen, Vorgabe 8."),
    width: z.number().min(2).max(60).optional().describe("Ausschlag der Windungen, Vorgabe 14."),
    ...{ color: look.color, stroke: look.stroke, opacity: look.opacity, enter: look.enter, at: look.at, sentence: look.sentence },
  })
  .describe("Eine Feder zwischen zwei Punkten oder Formen; dehnt und staucht sich mit.");

const ChildShapes = [RectShape, CircleShape, EllipseShape, LineShape, PathShape, PolygonShape, ArcShape, TextShape, MathShape, IconShape, CodeShape, TableShape, AxesShape, CurveShape, PointShape, SpringShape] as const;
const GroupShape = z
  .object({
    type: z.literal("group"),
    id: ShapeId,
    x: Num("Ursprung der Gruppe x. Die Kinder stehen relativ dazu."),
    y: Num("Ursprung y."),
    children: z
      .array(z.looseObject({ type: z.string().describe("Formtyp wie in draw, außer group."), id: ShapeId }))
      .min(1)
      .max(MAX_CHILDREN)
      .describe("Die Formen der Gruppe, aufgebaut wie in draw (keine weitere group darin), mit Koordinaten relativ zu x, y. Jede mit eigener, szenenweit eindeutiger id."),
    ...look,
  })
  .describe(
    "Formen, die sich gemeinsam bewegen: move, rotate und scale an der Gruppe nehmen alle Kinder mit. Gedreht wird um x, y (oder pivot). " +
      "Pendel: Gruppe am Aufhängepunkt, Faden und Kugel nach unten, dann rotate. Rad, Zeiger, Molekül, Auto.",
  );

export const ShapeSchema = z
  .discriminatedUnion("type", [...ChildShapes, GroupShape])
  .describe(`Eine Form auf der Zeichenfläche. ${COMMON}`);

export const AnimSchema = z
  .object({
    do: z
      .enum(ANIM_VERBS as unknown as [string, ...string[]])
      .describe(
        "Was passiert: " +
          'move (to: [x, y] = neue Lage von x, y bzw. Mitte bei Linien, oder by: [dx, dy]), ' +
          "rotate (to: Grad, oder by: Grad dazu), scale (to: Faktor), fade (to: Deckkraft 0-1; 0 = unsichtbar, bleibt aber im Bild), " +
          'color (to: Farbe), change (to: {Feld: Wert, ...}: beliebige Felder weich ändern, z. B. {"w": 300}, {"params": {"a": 2}}, {"x": 3} bei einem Punkt auf einer Kurve, {"text": "neu"}, {"highlightLines": [3]}), ' +
          "along (path: ID einer Linie, eines Wegs, Kreises, einer Kurve oder Punkte [[x,y],...]; die Form fährt mit ihrer Mitte daran entlang), " +
          "swap (with: ID; zwei Formen tauschen im Bogen die Plätze, z. B. beim Sortieren), count (to: Zahl; text mit value zählt), " +
          "draw (Umriss zeichnet sich), erase (Umriss verschwindet rückwärts), pulse (kurz größer, lenkt den Blick), shake (wackeln: Fehler, Kollision), stop (beendet Schleifen auf der Form).",
      ),
    target: z.union([z.string(), z.array(z.string()).min(1).max(20)]).describe("ID der Form oder mehrere IDs. Bei mehreren mit stagger nacheinander."),
    to: z.union([z.number(), PointXY, z.string(), z.record(z.string(), z.unknown())]).optional().describe("Ziel, je nach do (siehe dort)."),
    by: z.union([z.number(), PointXY]).optional().describe("move: Verschiebung [dx, dy]; rotate: Grad dazu."),
    path: z.union([z.string(), z.array(PointXY).min(2).max(MAX_POINTS_PATH)]).optional().describe("along: ID der Bahn oder Punkte."),
    turn: z.boolean().optional().describe("along: in Fahrtrichtung drehen (Auto, Pfeil, Fisch)."),
    with: z.string().optional().describe("swap: der Tauschpartner."),
    sentence: z.number().int().min(1).max(20).optional().describe("Startet, wenn dieser Satz von say beginnt (ab 1). So passiert die Bewegung genau, während davon gesprochen wird."),
    at: z.number().min(0).max(30).optional().describe("Sekunden Verzögerung innerhalb des Satzes, gezählt ab dem Moment, in dem die neuen Formen des Satzes erschienen sind."),
    duration: z.number().min(0.1).max(20).optional().describe("Dauer in Sekunden. Vorgaben: move 0.8, along 1.6, swap 0.9, count 1.2. Gemächlich ist besser als hektisch."),
    ease: z.enum(EASES as unknown as [string, ...string[]]).optional().describe('Verlauf: smooth (Vorgabe), linear (gleichmäßig, z. B. Fließen, Drehen), in, out, sine (Pendel, Schwingung), bounce (Aufprall), elastic, back.'),
    loop: z.boolean().optional().describe("Endlos wiederholen (Drehen, Kreisen, Fließen, Schwingen). Läuft über die folgenden Schritte weiter, bis stop, eine neue Bewegung derselben Art oder hide. Mit yoyo hin und her."),
    times: z.number().int().min(1).max(20).optional().describe("So oft wiederholen (ohne loop)."),
    yoyo: z.boolean().optional().describe("Bei Wiederholung zurück statt von vorn (hin und her)."),
    stagger: z.number().min(0).max(5).optional().describe("Bei mehreren Zielen: so viele Sekunden versetzt, eins nach dem anderen."),
  })
  .describe("Eine Bewegung. Sie zeigt, was passiert: Daten wandern, Werte tauschen, Teile drehen sich, Größen ändern sich.");

const EXAMPLE_STEPS = [
  {
    id: "s1",
    say: "Links ist dein Browser, rechts ein Server irgendwo im Internet. Dazwischen liegt die Leitung.",
    draw: [
      { type: "text", id: "titel", x: 480, y: 50, text: "Ein HTTP-Request", size: 28, bold: true },
      { type: "icon", id: "browser", name: "browser", x: 170, y: 250, size: 90, color: "blue" },
      { type: "text", id: "browser-name", x: 170, y: 325, text: "Browser", size: 20 },
      { type: "icon", id: "server", name: "server", x: 790, y: 250, size: 90, color: "teal" },
      { type: "text", id: "server-name", x: 790, y: 325, text: "Server", size: 20 },
      { type: "line", id: "leitung", from: [240, 250], to: [720, 250], color: "gray", dash: true, sentence: 2 },
    ],
  },
  {
    id: "s2",
    say: "Der Browser packt seine Bitte in ein Paket. Das Paket wandert über die Leitung zum Server.",
    draw: [{ type: "rect", id: "anfrage", x: 220, y: 226, w: 130, h: 48, text: "GET /", color: "blue", fill: "solid" }],
    animate: [{ do: "along", target: "anfrage", path: "leitung", sentence: 2, duration: 2 }],
  },
  {
    id: "s3",
    say: "Der Server sucht die Seite heraus. Dann schickt er sie zurück, zweihundert heißt alles in Ordnung.",
    draw: [{ type: "rect", id: "antwort", x: 610, y: 296, w: 130, h: 48, text: "200 OK", color: "green", fill: "solid", sentence: 2 }],
    hide: ["anfrage"],
    animate: [
      { do: "pulse", target: "server", times: 2 },
      { do: "move", target: "antwort", to: [220, 296], sentence: 2, duration: 2 },
    ],
    highlight: ["server"],
  },
];

const EXAMPLE_INSERT = [
  {
    id: "q1",
    say: "Gute Frage. Das Paket ist nur Text: die erste Zeile sagt, was der Browser will.",
    draw: [{ type: "code", id: "get-text", x: 300, y: 380, text: "GET /index.html HTTP/1.1\nHost: beispiel.de", size: 18, highlightLines: [1] }],
    highlight: ["get-text"],
  },
  {
    id: "q2",
    say: "Darunter stehen Angaben wie der Name der Seite. Zurück zu unserem Paket.",
    animate: [{ do: "change", target: "get-text", to: { highlightLines: [2] } }],
    hide: ["get-text"],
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
          'Zahlen und Zeichen so, wie man sie spricht ("a Quadrat plus b Quadrat"). Jeder Satz kann mit sentence eigene Formen und Bewegungen auslösen.',
      ),
    draw: z
      .array(ShapeSchema)
      .max(MAX_DRAW)
      .optional()
      .describe(
        `Formen, die in diesem Schritt NEU erscheinen oder sich ändern (gleiche id). Alles Frühere bleibt stehen, bis es mit hide verschwindet. Die Zeichenfläche ist ${CANVAS_W} breit und ${CANVAS_H} hoch, ` +
          "x nach rechts, y nach UNTEN, (0, 0) oben links. Halte 20 Punkte Abstand zum Rand. Plane das ganze Bild vorher: wo was steht, wo Platz für Späteres bleibt, damit sich nichts überlappt. " +
          "Texte brauchen Platz: eine Zeile in Größe 20 ist etwa 11 Punkte pro Zeichen breit und 25 hoch.",
      ),
    animate: z
      .array(AnimSchema)
      .max(MAX_ANIMS)
      .optional()
      .describe(
        "Bewegungen in diesem Schritt, ausgerechnet ab dem Bild nach draw. Damit wird die Erklärung lebendig: zeige den Vorgang, statt ihn nur hinzustellen. " +
          "Was sich bewegt, bleibt danach dort, wo die Bewegung endet (außer bei loop und yoyo mit gerader Zahl von times). Mit sentence und at passen Bewegungen genau zum gesprochenen Satz.",
      ),
    hide: z.array(z.string()).optional().describe("IDs von Formen, die zu Beginn des Schritts verschwinden. Linien an diesen Formen verschwinden mit. Räum auf, was nicht mehr gebraucht wird."),
    highlight: z.array(z.string()).optional().describe("IDs von Formen, die in diesem Schritt leuchten, weil say gerade von ihnen spricht. Gilt nur für diesen Schritt. Meist 1-2."),
    note: z.string().max(MAX_NOTE).optional().describe(`Optional: Merksatz unten im Bild, höchstens ${MAX_NOTE} Zeichen. Gilt nur für diesen Schritt.`),
    quiz: QuizSchema.optional(),
  })
  .describe("Ein Schritt der Erklärung: ein Gedanke, gesprochen und gleichzeitig gezeichnet und bewegt.");

export const TopicSchema = z.string().min(1).max(80).describe('Titel der Erklärung, z. B. "Wie ein HTTP-Request abläuft".');

export const StepsSchema = z
  .array(StepSchema)
  .min(MIN_STEPS)
  .max(MAX_STEPS)
  .describe(
    `Die Schritte in Reihenfolge, mindestens ${MIN_STEPS}, höchstens ${MAX_STEPS}. Baue das Bild nach und nach auf: ` +
      "Schritt 1 zeigt nur das Nötigste, jeder weitere fügt wenig hinzu, bewegt etwas und blendet Erledigtes aus.",
  )
  .meta({ examples: [EXAMPLE_STEPS] });

export const InsertedStepsSchema = z
  .array(StepSchema)
  .min(1)
  .max(6)
  .describe(
    "1-3 Schritte (höchstens 6), die nur die Frage beantworten. Alles, was im Bild ist, steht weiter zur Verfügung und kann über seine ID angesprochen und bewegt werden. " +
      "Zeichne Neues in freie Bereiche. Blende im letzten eingeschobenen Schritt alles wieder aus, was du nur für die Antwort gezeigt hast, und setze zurück, was du bewegt hast - nichts, was die weitere Erklärung noch braucht.",
  )
  .meta({ examples: [EXAMPLE_INSERT] });

export const SceneSchema = z.object({ topic: TopicSchema, steps: StepsSchema });

/**
 * Wie InsertedStepsSchema, aber draw und animate nur grob beschrieben. Für das Werkzeug insert_steps:
 * Claude kennt das genaue Format schon aus show_explanation, so steht es nicht zweimal im Kontext.
 */
export const InsertedStepsBriefSchema = z
  .array(
    StepSchema.extend({
      draw: z.array(z.looseObject({ type: z.string(), id: z.string() })).max(MAX_DRAW).optional().describe("Neue oder geänderte Formen, genau wie draw bei show_explanation."),
      animate: z.array(z.looseObject({ do: z.string() })).max(MAX_ANIMS).optional().describe("Bewegungen, genau wie animate bei show_explanation."),
    }),
  )
  .min(1)
  .max(6)
  .describe(InsertedStepsSchema.description ?? "")
  .meta({ examples: [EXAMPLE_INSERT] });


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
