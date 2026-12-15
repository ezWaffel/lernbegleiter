/**
 * Fertige Beispiel-Szenen zum Ausprobieren, jeweils mit einer Beispiel-Nachfrage.
 * Alle zeichnen auf der freien Zeichenfläche (960 × 540, y nach unten) und bewegen dort ihre Formen:
 * zwei aus jedem Fach (Informatik, Mathe, Naturwissenschaften, Netzwerke).
 */
import type { z } from "zod";
import type { StepSchema } from "./schema.js";

/** Ein Schritt so, wie Claude ihn schreibt (vor der Bereinigung). */
export type StepInput = z.input<typeof StepSchema>;
type DrawInput = NonNullable<StepInput["draw"]>[number];

export interface Example {
  key: string;
  scene: { topic: string; steps: StepInput[] };
  insert: { afterStepId: string; question: string; steps: StepInput[] };
}

// ---------------------------------------------------------------- Netzwerke: HTTP

const http: Example = {
  key: "http",
  scene: {
    topic: "Wie ein HTTP-Request abläuft",
    steps: [
      {
        id: "s1",
        say: "Links ist dein Browser, rechts ein Server irgendwo im Internet. Dazwischen liegt die Leitung, über die beide miteinander reden.",
        draw: [
          { type: "text", id: "titel", x: 480, y: 50, text: "Ein HTTP-Request", size: 28, bold: true },
          { type: "icon", id: "browser", name: "browser", x: 150, y: 250, size: 90, color: "blue" },
          { type: "text", id: "browser-name", x: 150, y: 320, text: "Browser", size: 20 },
          { type: "icon", id: "server", name: "server", x: 810, y: 250, size: 90, color: "teal" },
          { type: "text", id: "server-name", x: 810, y: 320, text: "Server", size: 20 },
          { type: "line", id: "leitung", from: [250, 250], to: [710, 250], color: "gray", dash: true, sentence: 2 },
        ],
        highlight: ["browser"],
      },
      {
        id: "s2",
        say: "Der Browser packt seine Bitte in ein kleines Paket. Das Paket wandert über die Leitung zum Server.",
        draw: [{ type: "rect", id: "anfrage", x: 195, y: 228, w: 110, h: 44, text: "GET /", color: "blue", fill: "solid" }],
        animate: [{ do: "along", target: "anfrage", path: "leitung", sentence: 2, duration: 2 }],
        note: "Die Bitte heißt Request",
      },
      {
        id: "s3",
        say: "Der Server liest die Bitte. Er sucht die passende Seite heraus und baut die Antwort zusammen.",
        hide: ["anfrage"],
        draw: [{ type: "icon", id: "arbeit", name: "zahnrad", x: 810, y: 150, size: 52, color: "orange" }],
        animate: [{ do: "rotate", target: "arbeit", by: 360, duration: 2, ease: "linear", loop: true }],
        highlight: ["server"],
      },
      {
        id: "s4",
        say: "Dann schickt er die Seite zurück. Die Zahl zweihundert vorne drauf bedeutet: alles in Ordnung.",
        hide: ["arbeit"],
        draw: [{ type: "rect", id: "antwort", x: 645, y: 228, w: 130, h: 44, text: "200 OK", color: "green", fill: "solid" }],
        animate: [
          { do: "along", target: "antwort", path: [[710, 250], [250, 250]], duration: 2 },
          { do: "pulse", target: "antwort", sentence: 2 },
        ],
        note: "Die Antwort heißt Response",
      },
      {
        id: "s5",
        say: "Der Browser baut aus der Antwort die fertige Seite. Das alles dauert meist nur Bruchteile einer Sekunde.",
        hide: ["antwort"],
        draw: [
          { type: "rect", id: "seite", x: 50, y: 360, w: 200, h: 120, text: "Startseite", color: "blue", enter: "grow" },
          { type: "text", id: "dauer", x: 480, y: 420, text: "Dauer: {} ms", value: 0, size: 24, sentence: 2 },
        ],
        animate: [{ do: "count", target: "dauer", to: 85, sentence: 2, duration: 1.5 }],
        highlight: ["seite"],
        note: "Anfrage hin, Antwort zurück",
      },
    ],
  },
  insert: {
    afterStepId: "s2",
    question: "Was steht eigentlich in dem Paket?",
    steps: [
      {
        id: "q1",
        say: "Das Paket ist reiner Text. In der ersten Zeile steht, was der Browser will: die Startseite. Darunter steht, bei welcher Adresse er fragt.",
        draw: [{ type: "code", id: "get-text", x: 330, y: 330, text: "GET / HTTP/1.1\nHost: beispiel.de\nAccept: text/html", size: 18, highlightLines: [1] }],
        animate: [{ do: "change", target: "get-text", to: { highlightLines: [2] }, sentence: 3 }],
        highlight: ["get-text"],
      },
      { id: "q2", say: "Mehr braucht der Server nicht. Weiter geht's mit dem Paket.", hide: ["get-text"] },
    ],
  },
};

// ---------------------------------------------------------------- Informatik: Bubblesort

const cellX = (i: number) => 165 + i * 130;
const cell = (i: number, value: number): DrawInput => ({ type: "rect", id: `c${i}`, x: cellX(i), y: 200, w: 90, h: 90, text: String(value), textSize: 32, color: "blue", sentence: 1 });
const index = (i: number): DrawInput => ({ type: "text", id: `i${i}`, x: cellX(i) + 45, y: 320, text: `Platz ${i + 1}`, size: 16, color: "gray", sentence: 2 });

const bubblesort: Example = {
  key: "bubblesort",
  scene: {
    topic: "Bubblesort",
    steps: [
      {
        id: "s1",
        say: "Wir wollen diese fünf Zahlen der Größe nach sortieren. Bubblesort vergleicht dafür immer nur zwei Nachbarn.",
        draw: [
          { type: "text", id: "titel", x: 480, y: 60, text: "Bubblesort", size: 28, bold: true },
          ...[5, 2, 8, 1, 4].map((v, i) => cell(i, v)),
          ...[0, 1, 2, 3, 4].map(index),
        ],
      },
      {
        id: "s2",
        say: "Die Lupe schaut auf die ersten beiden. Fünf ist größer als zwei, also tauschen sie die Plätze.",
        draw: [{ type: "rect", id: "lupe", x: 150, y: 185, w: 250, h: 120, color: "orange", fill: "none", stroke: 3, dash: true }],
        animate: [{ do: "swap", target: "c0", with: "c1", sentence: 2 }],
        highlight: ["lupe"],
      },
      {
        id: "s3",
        say: "Die Lupe rückt eins weiter. Fünf und acht stehen schon richtig herum, also passiert nichts.",
        animate: [
          { do: "move", target: "lupe", by: [130, 0] },
          { do: "pulse", target: ["c0", "c2"], sentence: 2 },
        ],
      },
      {
        id: "s4",
        say: "Acht und eins stehen falsch herum, sie tauschen. Dann sind acht und vier dran, auch sie tauschen.",
        animate: [
          { do: "move", target: "lupe", by: [130, 0] },
          { do: "swap", target: "c2", with: "c3", at: 0.6 },
          { do: "move", target: "lupe", by: [130, 0], sentence: 2 },
          { do: "swap", target: "c2", with: "c4", sentence: 2, at: 0.6 },
        ],
      },
      {
        id: "s5",
        say: "Die größte Zahl ist ganz nach hinten gewandert, wie eine Blase, die im Wasser aufsteigt. Sie steht jetzt an ihrem Platz.",
        hide: ["lupe"],
        animate: [{ do: "color", target: "c2", to: "green" }],
        highlight: ["c2"],
        note: "Nach jedem Durchlauf ist die Größte hinten",
      },
      {
        id: "s6",
        say: "Im zweiten Durchlauf wandert die Fünf nach hinten. Im dritten tauschen nur noch Zwei und Eins.",
        animate: [
          { do: "swap", target: "c0", with: "c3" },
          { do: "swap", target: "c0", with: "c4", at: 1.1 },
          { do: "color", target: "c0", to: "green", at: 2 },
          { do: "swap", target: "c1", with: "c3", sentence: 2 },
        ],
      },
      {
        id: "s7",
        say: "Fertig, alle Zahlen stehen in der richtigen Reihenfolge. Weil immer nur Nachbarn verglichen werden, braucht Bubblesort bei vielen Zahlen sehr viele Schritte.",
        animate: [{ do: "color", target: ["c3", "c1", "c4"], to: "green", stagger: 0.25 }],
        note: "Einfach, aber langsam",
        quiz: { question: "Was vergleicht Bubblesort in jedem Schritt?", options: ["Zwei Nachbarn", "Die erste und die letzte Zahl", "Alle Zahlen auf einmal"], answer: 1, explain: "Immer nur zwei Nachbarn, und die tauschen, wenn sie falsch herum stehen." },
      },
    ],
  },
  insert: {
    afterStepId: "s2",
    question: "Warum vergleicht man nur Nachbarn?",
    steps: [
      {
        id: "q1",
        say: "Weil man so immer nur zwei Zahlen auf einmal anschauen muss. Das ist sehr einfach, kostet aber viele Vergleiche.",
        draw: [{ type: "text", id: "q-tipp", x: 480, y: 420, text: "Nur Nachbarn: einfach, aber viele Schritte", size: 20, color: "orange" }],
        highlight: ["q-tipp"],
      },
      { id: "q2", say: "Und jetzt zurück zu unserer Reihe.", hide: ["q-tipp"] },
    ],
  },
};

// ---------------------------------------------------------------- Informatik: Binäre Suche

const sorted = [3, 7, 12, 18, 25, 31, 40, 46, 52];
const bx = (i: number) => 120 + i * 90;

const binaersuche: Example = {
  key: "binaersuche",
  scene: {
    topic: "Binäre Suche",
    steps: [
      {
        id: "s1",
        say: "Diese Zahlen sind der Größe nach sortiert. Wir suchen die einunddreißig, ohne jede Zahl einzeln anzuschauen.",
        draw: [
          { type: "text", id: "titel", x: 480, y: 60, text: "Wo steht die 31?", size: 28, bold: true },
          ...sorted.map((v, i): DrawInput => ({ type: "rect", id: `z${i}`, x: bx(i) - 40, y: 220, w: 80, h: 80, text: String(v), textSize: 26, color: "blue" })),
        ],
      },
      {
        id: "s2",
        say: "Wir schauen genau in die Mitte. Dort steht fünfundzwanzig, und das ist zu klein.",
        draw: [
          { type: "rect", id: "bereich", x: 70, y: 205, w: 820, h: 110, color: "blue", fill: "none", dash: true },
          {
            type: "group",
            id: "zeiger",
            x: bx(4),
            y: 320,
            children: [
              { type: "polygon", id: "zeiger-spitze", points: [[0, 0], [-13, 22], [13, 22]], color: "orange", fill: "solid" },
              { type: "text", id: "zeiger-text", x: 0, y: 42, text: "Mitte", size: 18, color: "orange" },
            ],
          },
        ],
        animate: [{ do: "color", target: "z4", to: "red", sentence: 2 }],
        highlight: ["z4"],
      },
      {
        id: "s3",
        say: "Die einunddreißig kann also nur rechts davon liegen. Die ganze linke Hälfte fällt mit einem Blick weg.",
        animate: [
          { do: "fade", target: ["z0", "z1", "z2", "z3", "z4"], to: 0.25, sentence: 2 },
          { do: "change", target: "bereich", to: { x: bx(5) - 50, w: 370 }, sentence: 2 },
        ],
        note: "Jeder Blick halbiert den Rest",
      },
      {
        id: "s4",
        say: "Die neue Mitte ist die vierzig. Die ist zu groß, also bleibt nur noch die linke Seite davon.",
        animate: [
          { do: "move", target: "zeiger", to: [bx(6), 320] },
          { do: "color", target: "z6", to: "red", at: 0.9 },
          { do: "fade", target: ["z6", "z7", "z8"], to: 0.25, sentence: 2 },
          { do: "change", target: "bereich", to: { w: 100 }, sentence: 2 },
        ],
      },
      {
        id: "s5",
        say: "Übrig ist ein einziger Platz, und da steht die einunddreißig. Gefunden nach nur drei Blicken!",
        animate: [
          { do: "move", target: "zeiger", to: [bx(5), 320] },
          { do: "color", target: "z5", to: "green", sentence: 2 },
          { do: "pulse", target: "z5", sentence: 2, at: 0.3 },
        ],
        highlight: ["z5"],
      },
      {
        id: "s6",
        say: "Bei tausend Zahlen braucht die einfache Suche im schlimmsten Fall tausend Blicke. Die binäre Suche kommt mit zehn aus.",
        draw: [
          { type: "text", id: "lin-name", x: 60, y: 427, text: "Einfache Suche", size: 18, align: "left" },
          { type: "rect", id: "lin-balken", x: 230, y: 410, w: 4, h: 34, r: 4, color: "red", fill: "solid" },
          { type: "text", id: "lin-zahl", x: 810, y: 427, text: "{}", value: 0, size: 20, align: "left", bold: true },
          { type: "text", id: "bin-name", x: 60, y: 487, text: "Binäre Suche", size: 18, align: "left", sentence: 2 },
          { type: "rect", id: "bin-balken", x: 230, y: 470, w: 4, h: 34, r: 4, color: "green", fill: "solid", sentence: 2 },
          { type: "text", id: "bin-zahl", x: 810, y: 487, text: "{}", value: 0, size: 20, align: "left", bold: true, sentence: 2 },
        ],
        animate: [
          { do: "change", target: "lin-balken", to: { w: 560 }, duration: 2 },
          { do: "count", target: "lin-zahl", to: 1000, duration: 2 },
          { do: "change", target: "bin-balken", to: { w: 8 }, sentence: 2 },
          { do: "count", target: "bin-zahl", to: 10, sentence: 2 },
        ],
        quiz: { question: "Was muss für die binäre Suche gelten?", options: ["Die Zahlen sind sortiert", "Es sind genau neun Zahlen", "Die gesuchte Zahl steht in der Mitte"], answer: 1, explain: "Nur bei sortierten Zahlen weiß man, auf welcher Seite die gesuchte liegt." },
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Warum muss die Liste sortiert sein?",
    steps: [
      {
        id: "q1",
        say: "Nur wenn sie sortiert ist, wissen wir, dass links von der Mitte alles kleiner ist. Sonst könnte sich die einunddreißig auch links verstecken.",
        draw: [{ type: "text", id: "q-warnung", x: 480, y: 150, text: "Unsortiert: kein Schluss möglich", size: 20, color: "red" }],
        animate: [{ do: "shake", target: ["z0", "z1", "z2", "z3", "z4"], sentence: 2 }],
        highlight: ["q-warnung"],
      },
      { id: "q2", say: "Unsere Zahlen sind sortiert, also dürfen wir die Hälfte wegwerfen.", hide: ["q-warnung"] },
    ],
  },
};

// ---------------------------------------------------------------- Mathe: Pythagoras

// Rechter Winkel bei A, Seiten 4 und 3 (je 44 Punkte), Hypotenuse 5.
const A: [number, number] = [290, 333];
const B: [number, number] = [466, 333];
const C: [number, number] = [290, 201];

const pythagoras: Example = {
  key: "pythagoras",
  scene: {
    topic: "Der Satz des Pythagoras",
    steps: [
      {
        id: "s1",
        say: "Hier ist ein rechtwinkliges Dreieck. Der rechte Winkel sitzt unten links.",
        draw: [
          { type: "polygon", id: "dreieck", points: [A, B, C], color: "blue" },
          { type: "arc", id: "rechter", x: A[0], y: A[1], r: 30, start: 0, end: 90, fill: "light", color: "orange", sentence: 2 },
        ],
        highlight: ["rechter"],
      },
      {
        id: "s2",
        say: "Die beiden kurzen Seiten heißen Katheten, wir nennen sie a und b. Die lange Seite gegenüber vom rechten Winkel heißt Hypotenuse, kurz c.",
        draw: [
          { type: "line", id: "seite-a", from: A, to: B, color: "green", stroke: 4, text: "a", textSize: 22 },
          { type: "line", id: "seite-b", from: A, to: C, color: "purple", stroke: 4, text: "b", textSize: 22, at: 0.4 },
          { type: "line", id: "seite-c", from: B, to: C, color: "red", stroke: 4, text: "c", textSize: 22, sentence: 2 },
        ],
        highlight: ["seite-c"],
      },
      {
        id: "s3",
        say: "Jetzt setzen wir auf jede Seite ein Quadrat. Seine Fläche ist die Seite mal sich selbst, also a Quadrat, b Quadrat und c Quadrat.",
        draw: [
          { type: "polygon", id: "quadrat-a", points: [A, B, [466, 509], [290, 509]], color: "green", text: "a²", textSize: 28, enter: "grow", sentence: 2 },
          { type: "polygon", id: "quadrat-b", points: [A, [158, 333], [158, 201], C], color: "purple", text: "b²", textSize: 28, enter: "grow", sentence: 2 },
          { type: "polygon", id: "quadrat-c", points: [B, C, [422, 25], [598, 157]], color: "red", text: "c²", textSize: 28, enter: "grow", sentence: 2 },
        ],
      },
      {
        id: "s4",
        say: "Pythagoras hat entdeckt: Die beiden kleinen Quadrate zusammen sind genau so groß wie das große.",
        draw: [{ type: "math", id: "satz", x: 780, y: 190, latex: "a^2 + b^2 = c^2", size: 36 }],
        animate: [{ do: "pulse", target: ["quadrat-a", "quadrat-b", "quadrat-c"], stagger: 0.5, at: 0.4 }],
        highlight: ["satz"],
        note: "Gilt nur mit rechtem Winkel",
      },
      {
        id: "s5",
        say: "Mit Zahlen: a ist vier und b ist drei. Dann ist c Quadrat sechzehn plus neun, also fünfundzwanzig. Die Hypotenuse ist also fünf lang.",
        draw: [
          { type: "math", id: "zahlen", x: 780, y: 290, latex: "4^2 + 3^2 = 16 + 9 = 25", size: 24, sentence: 2 },
          { type: "math", id: "ergebnis", x: 780, y: 360, latex: "c = \\sqrt{25} = 5", size: 30, color: "red", sentence: 3 },
        ],
        highlight: ["ergebnis"],
      },
      {
        id: "s6",
        say: "Das gilt für jedes rechtwinklige Dreieck, egal wie groß. Damit kannst du jede fehlende Seite ausrechnen.",
        animate: [{ do: "pulse", target: "satz", at: 0.3 }],
        highlight: ["satz"],
        quiz: { question: "Welche Seite ist die Hypotenuse?", options: ["Die längste, gegenüber vom rechten Winkel", "Die kürzeste Seite", "Die Seite unten"], answer: 1 },
      },
    ],
  },
  insert: {
    afterStepId: "s4",
    question: "Warum heißt das Quadrat?",
    steps: [
      {
        id: "q1",
        say: "Weil a Quadrat genau die Fläche des Quadrats über a ist. Bei a gleich vier passen sechzehn kleine Kästchen hinein.",
        draw: [
          {
            type: "group",
            id: "raster",
            x: A[0],
            y: A[1],
            children: [
              ...[44, 88, 132].map((d): DrawInput => ({ type: "line", id: `raster-v${d}`, from: [d, 0], to: [d, 176], color: "green", stroke: 1.5 })),
              ...[44, 88, 132].map((d): DrawInput => ({ type: "line", id: `raster-h${d}`, from: [0, d], to: [176, d], color: "green", stroke: 1.5 })),
            ],
            sentence: 2,
          },
        ],
        highlight: ["quadrat-a"],
      },
      { id: "q2", say: "So kannst du dir jedes der Quadrate vorstellen. Zurück zum Satz.", hide: ["raster"] },
    ],
  },
};

// ---------------------------------------------------------------- Mathe: Parabel verschieben

const funktion: Example = {
  key: "funktion",
  scene: {
    topic: "Parabeln verschieben und strecken",
    steps: [
      {
        id: "s1",
        say: "Das ist ein Koordinatensystem. Darin zeichnen wir die Normalparabel, also x Quadrat.",
        draw: [
          { type: "axes", id: "ks", x: 70, y: 40, w: 520, h: 460, xRange: [-4, 4], yRange: [-2, 8], grid: true, xLabel: "x", yLabel: "y" },
          { type: "curve", id: "f", in: "ks", fn: "a*(x-d)^2+c", params: { a: 1, d: 0, c: 0 }, text: "f", color: "blue", stroke: 3, sentence: 2 },
          { type: "math", id: "term", x: 780, y: 90, latex: "f(x) = x^2", size: 30, sentence: 2 },
        ],
      },
      {
        id: "s2",
        say: "Ein Punkt wandert auf der Kurve entlang. In der Mitte liegt der tiefste Punkt.",
        draw: [{ type: "point", id: "p", in: "ks", on: "f", x: -2.5, y: 0, color: "orange", r: 8, text: "P" }],
        animate: [
          { do: "change", target: "p", to: { x: 2.5 }, duration: 2.5 },
          { do: "change", target: "p", to: { x: 0 }, sentence: 2, duration: 1.5 },
        ],
      },
      {
        id: "s3",
        say: "Jetzt setzen wir einen Faktor a davor. Ist a groß, wird die Parabel schmal. Ist a klein, wird sie breit.",
        draw: [
          { type: "math", id: "term", x: 780, y: 90, latex: "f(x) = a \\cdot x^2", size: 30 },
          { type: "text", id: "a-wert", x: 780, y: 170, text: "a = {}", value: 1, decimals: 1, size: 24, color: "purple" },
        ],
        animate: [
          { do: "change", target: "f", to: { params: { a: 3 } }, sentence: 2, duration: 1.2 },
          { do: "count", target: "a-wert", to: 3, sentence: 2, duration: 1.2 },
          { do: "change", target: "f", to: { params: { a: 0.4 } }, sentence: 3, duration: 1.2 },
          { do: "count", target: "a-wert", to: 0.4, sentence: 3, duration: 1.2 },
        ],
        highlight: ["a-wert"],
      },
      {
        id: "s4",
        say: "Mit d schiebst du sie nach rechts oder links. Und mit c nach oben oder unten.",
        draw: [
          { type: "math", id: "term", x: 780, y: 90, latex: "f(x) = a\\,(x-d)^2 + c", size: 30 },
          { type: "text", id: "d-wert", x: 780, y: 215, text: "d = {}", value: 0, size: 24, color: "teal" },
          { type: "text", id: "c-wert", x: 780, y: 260, text: "c = {}", value: 0, size: 24, color: "red", sentence: 2 },
        ],
        animate: [
          { do: "change", target: "f", to: { params: { a: 1 } }, duration: 0.6 },
          { do: "count", target: "a-wert", to: 1, duration: 0.6 },
          { do: "change", target: "f", to: { params: { d: 2 } }, at: 0.6, duration: 1.4 },
          { do: "change", target: "p", to: { x: 2 }, at: 0.6, duration: 1.4 },
          { do: "count", target: "d-wert", to: 2, at: 0.6, duration: 1.4 },
          { do: "change", target: "f", to: { params: { c: 3 } }, sentence: 2, duration: 1.4 },
          { do: "count", target: "c-wert", to: 3, sentence: 2, duration: 1.4 },
        ],
      },
      {
        id: "s5",
        say: "Der tiefste Punkt heißt Scheitel. Er liegt immer genau bei d und c, hier also bei zwei und drei.",
        animate: [
          { do: "change", target: "p", to: { text: "S(2 | 3)", labelPos: "bottom-right" } },
          { do: "pulse", target: "p", sentence: 2 },
        ],
        highlight: ["p"],
        note: "Scheitel bei (d | c)",
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Und wenn a negativ ist?",
    steps: [
      {
        id: "q1",
        say: "Dann klappt die Parabel nach unten. Sie öffnet sich nicht mehr wie ein Tal, sondern sieht aus wie ein Hügel.",
        animate: [
          { do: "change", target: "f", to: { params: { a: -1 } }, duration: 1.2 },
          { do: "count", target: "a-wert", to: -1, duration: 1.2 },
        ],
        highlight: ["f"],
      },
      {
        id: "q2",
        say: "Wir stellen a wieder zurück und machen weiter.",
        animate: [
          { do: "change", target: "f", to: { params: { a: 0.4 } } },
          { do: "count", target: "a-wert", to: 0.4 },
        ],
      },
    ],
  },
};

// ---------------------------------------------------------------- Naturwissenschaften: Pendel

const pendel: Example = {
  key: "pendel",
  scene: {
    topic: "Wie ein Pendel schwingt",
    steps: [
      {
        id: "s1",
        say: "Ein Pendel ist eine Kugel an einem Faden. In Ruhe hängt sie genau senkrecht nach unten.",
        draw: [
          { type: "rect", id: "decke", x: 200, y: 60, w: 200, h: 20, r: 2, color: "gray", fill: "solid" },
          {
            type: "group",
            id: "pendel",
            x: 300,
            y: 80,
            children: [
              { type: "line", id: "faden", from: [0, 0], to: [0, 260], color: "ink", stroke: 2 },
              { type: "circle", id: "kugel", x: 0, y: 260, r: 28, color: "blue", fill: "solid", text: "m" },
            ],
          },
          { type: "line", id: "lot", from: [300, 80], to: [300, 420], color: "gray", dash: true, stroke: 1.5, sentence: 2 },
        ],
      },
      {
        id: "s2",
        say: "Wir lenken die Kugel zur Seite aus. Dann lassen wir los, und sie schwingt hin und her.",
        animate: [
          { do: "rotate", target: "pendel", to: 35, duration: 1.2 },
          { do: "rotate", target: "pendel", to: -35, sentence: 2, duration: 1.4, ease: "sine", loop: true, yoyo: true },
        ],
        highlight: ["kugel"],
      },
      {
        id: "s3",
        say: "Ganz außen steht die Kugel kurz still, dort steckt die Energie in der Höhe. Unten ist sie am schnellsten, dort steckt alles in der Bewegung.",
        draw: [
          { type: "text", id: "energie", x: 740, y: 170, text: "Energie", size: 22, bold: true },
          { type: "rect", id: "lage", x: 640, y: 200, w: 80, h: 240, r: 4, color: "orange", fill: "solid" },
          { type: "text", id: "lage-name", x: 680, y: 465, text: "Höhe", size: 18 },
          { type: "rect", id: "bewegung", x: 760, y: 430, w: 80, h: 10, r: 4, color: "teal", fill: "solid" },
          { type: "text", id: "bewegung-name", x: 800, y: 465, text: "Bewegung", size: 18 },
        ],
        animate: [
          { do: "rotate", target: "pendel", to: 35, duration: 0.5 },
          { do: "rotate", target: "pendel", to: -35, at: 0.5, duration: 1.4, ease: "sine", loop: true, yoyo: true },
          { do: "change", target: "lage", to: { y: 430, h: 10 }, at: 0.5, duration: 0.7, ease: "sine", loop: true, yoyo: true },
          { do: "change", target: "bewegung", to: { y: 200, h: 240 }, at: 0.5, duration: 0.7, ease: "sine", loop: true, yoyo: true },
        ],
        note: "Höhe wird zu Bewegung und zurück",
      },
      {
        id: "s4",
        say: "Wie lange eine Schwingung dauert, hängt nur von der Länge des Fadens ab. Die Masse der Kugel spielt keine Rolle.",
        draw: [{ type: "math", id: "formel", x: 740, y: 95, latex: "T = 2\\pi\\sqrt{\\frac{\\ell}{g}}", size: 30 }],
        highlight: ["formel"],
        note: "Langer Faden, langsame Schwingung",
      },
      {
        id: "s5",
        say: "In echt bremst die Luft das Pendel. Der Ausschlag wird kleiner, bis es wieder ruht, und die Energie ist zu Wärme geworden.",
        animate: [
          { do: "stop", target: ["pendel", "lage", "bewegung"] },
          { do: "rotate", target: "pendel", to: 0, duration: 3, ease: "out" },
          { do: "change", target: "lage", to: { y: 430, h: 10 }, duration: 3, ease: "out" },
          { do: "change", target: "bewegung", to: { y: 430, h: 10 }, duration: 3, ease: "out" },
        ],
        draw: [{ type: "icon", id: "waerme", name: "feuer", x: 900, y: 400, size: 44, color: "red", sentence: 2, enter: "pop" }],
        highlight: ["waerme"],
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Warum ist die Kugel unten am schnellsten?",
    steps: [
      {
        id: "q1",
        say: "Beim Herunterfallen wird Höhe in Bewegung umgewandelt. Unten ist die ganze Höhe verbraucht, also ist die Bewegung am größten.",
        draw: [{ type: "line", id: "q-pfeil", from: "lage", to: "bewegung", bend: 0.6, arrow: "end", color: "orange", stroke: 3, text: "wird zu" }],
        highlight: ["bewegung"],
      },
      { id: "q2", say: "Auf dem Weg nach oben passiert es umgekehrt. So geht es hin und her.", hide: ["q-pfeil"] },
    ],
  },
};

// ---------------------------------------------------------------- Naturwissenschaften: Wasserkreislauf

const wasserkreislauf: Example = {
  key: "wasserkreislauf",
  scene: {
    topic: "Der Wasserkreislauf",
    steps: [
      {
        id: "s1",
        say: "Die Sonne scheint auf das Meer und erwärmt das Wasser.",
        draw: [
          { type: "icon", id: "sonne", name: "sonne", x: 90, y: 90, size: 90, color: "orange" },
          { type: "polygon", id: "meer", points: [[20, 430], [430, 430], [430, 520], [20, 520]], color: "blue", text: "Meer" },
          { type: "polygon", id: "berg", points: [[430, 520], [430, 440], [620, 260], [760, 380], [940, 320], [940, 520]], color: "green" },
        ],
        animate: [{ do: "rotate", target: "sonne", by: 360, duration: 14, ease: "linear", loop: true }],
      },
      {
        id: "s2",
        say: "Dabei verdunstet ein Teil davon. Unsichtbarer Wasserdampf steigt nach oben.",
        draw: [
          ...[150, 250, 350].map((x): DrawInput => ({ type: "circle", id: `dampf${x}`, x, y: 410, r: 8, color: "teal", opacity: 0.8 })),
          { type: "text", id: "verdunstung", x: 250, y: 175, text: "Verdunstung", size: 18, color: "teal", sentence: 2 },
        ],
        animate: [{ do: "move", target: ["dampf150", "dampf250", "dampf350"], by: [0, -200], duration: 3, ease: "linear", loop: true, stagger: 1 }],
      },
      {
        id: "s3",
        say: "Oben ist es kalt. Der Dampf kühlt ab und wird zu winzigen Tröpfchen, und so entsteht eine Wolke.",
        hide: ["verdunstung"],
        draw: [{ type: "ellipse", id: "wolke", x: 270, y: 110, rx: 110, ry: 45, color: "gray", text: "Wolke", enter: "grow", sentence: 2 }],
        highlight: ["wolke"],
      },
      {
        id: "s4",
        say: "Der Wind treibt die Wolke zum Berg. Dort kühlt sie weiter ab, und es regnet.",
        hide: ["dampf150", "dampf250", "dampf350"],
        draw: [...[660, 700, 740, 780].map((x): DrawInput => ({ type: "line", id: `regen${x}`, from: [x, 170], to: [x - 4, 186], color: "blue", stroke: 2.5, sentence: 2 }))],
        animate: [
          { do: "move", target: "wolke", to: [720, 110], duration: 3 },
          { do: "move", target: ["regen660", "regen700", "regen740", "regen780"], by: [0, 90], duration: 0.9, ease: "linear", loop: true, stagger: 0.25, sentence: 2 },
        ],
      },
      {
        id: "s5",
        say: "Das Regenwasser fließt in Bächen und Flüssen zurück ins Meer. Und dann beginnt alles von vorn.",
        draw: [
          { type: "path", id: "fluss", points: [[700, 360], [640, 420], [540, 455], [440, 445]], smooth: true, arrow: "end", color: "blue", stroke: 5 },
          { type: "circle", id: "tropfen", x: 700, y: 360, r: 9, color: "blue", fill: "solid", sentence: 2 },
        ],
        animate: [{ do: "along", target: "tropfen", path: "fluss", duration: 3, ease: "linear", loop: true, sentence: 2 }],
        note: "Verdunsten, abregnen, zurückfließen",
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Warum ist es oben kälter?",
    steps: [
      {
        id: "q1",
        say: "Je höher man kommt, desto dünner ist die Luft, und dünne Luft kühlt ab. Pro Kilometer Höhe wird es etwa sechs Grad kälter.",
        draw: [
          { type: "icon", id: "q-thermo", name: "thermometer", x: 860, y: 100, size: 56, color: "red" },
          { type: "text", id: "q-grad", x: 860, y: 170, text: "{} °C", value: 15, size: 22, sentence: 2 },
        ],
        animate: [{ do: "count", target: "q-grad", to: -3, sentence: 2, duration: 2 }],
        highlight: ["q-grad"],
      },
      { id: "q2", say: "Deshalb kühlt der Dampf oben ab und wird zur Wolke.", hide: ["q-thermo", "q-grad"] },
    ],
  },
};

// ---------------------------------------------------------------- Netzwerke: TCP-Handshake

const handshake: Example = {
  key: "handshake",
  scene: {
    topic: "Der TCP-Handshake",
    steps: [
      {
        id: "s1",
        say: "Bevor zwei Rechner über TCP Daten tauschen, verabreden sie sich in drei Schritten. Links ist der Client, rechts der Server.",
        draw: [
          { type: "icon", id: "client", name: "computer", x: 150, y: 70, size: 64, color: "blue" },
          { type: "text", id: "client-name", x: 150, y: 125, text: "Client", size: 20 },
          { type: "icon", id: "server", name: "server", x: 810, y: 70, size: 64, color: "teal" },
          { type: "text", id: "server-name", x: 810, y: 125, text: "Server", size: 20 },
          { type: "line", id: "zeit-client", from: [150, 150], to: [150, 510], color: "gray", dash: true, sentence: 2 },
          { type: "line", id: "zeit-server", from: [810, 150], to: [810, 510], color: "gray", dash: true, sentence: 2 },
        ],
      },
      {
        id: "s2",
        say: "Zuerst schickt der Client ein SYN. Das heißt so viel wie: Ich möchte mich mit dir verbinden.",
        draw: [{ type: "rect", id: "syn", x: 110, y: 172, w: 80, h: 36, text: "SYN", textSize: 18, color: "blue", fill: "solid" }],
        animate: [{ do: "along", target: "syn", path: [[150, 190], [810, 250]], duration: 2.2 }],
        highlight: ["syn"],
      },
      {
        id: "s3",
        say: "Der Server antwortet mit SYN-ACK. Das heißt: Verstanden, ich bin auch bereit.",
        hide: ["syn"],
        draw: [
          { type: "line", id: "spur-syn", from: [150, 190], to: [810, 250], arrow: "end", color: "blue", text: "SYN", enter: "none" },
          { type: "rect", id: "synack", x: 750, y: 262, w: 120, h: 36, text: "SYN-ACK", textSize: 18, color: "purple", fill: "solid" },
        ],
        animate: [{ do: "along", target: "synack", path: [[810, 280], [150, 340]], duration: 2.2 }],
        highlight: ["synack"],
      },
      {
        id: "s4",
        say: "Zum Schluss bestätigt der Client mit ACK. Jetzt wissen beide voneinander, und die Verbindung steht.",
        hide: ["synack"],
        draw: [
          { type: "line", id: "spur-synack", from: [810, 280], to: [150, 340], arrow: "end", color: "purple", text: "SYN-ACK", enter: "none" },
          { type: "rect", id: "ack", x: 110, y: 352, w: 80, h: 36, text: "ACK", textSize: 18, color: "green", fill: "solid" },
        ],
        animate: [{ do: "along", target: "ack", path: [[150, 370], [810, 430]], duration: 2.2 }],
        highlight: ["ack"],
      },
      {
        id: "s5",
        say: "Ab jetzt fließen Daten in beide Richtungen, und jedes Paket wird bestätigt.",
        hide: ["ack"],
        draw: [
          { type: "line", id: "spur-ack", from: [150, 370], to: [810, 430], arrow: "end", color: "green", text: "ACK", enter: "none" },
          { type: "line", id: "verbindung", from: [150, 480], to: [810, 480], arrow: "both", color: "green", stroke: 4 },
          { type: "circle", id: "daten-hin", x: 150, y: 480, r: 9, color: "orange", fill: "solid" },
          { type: "circle", id: "daten-her", x: 810, y: 480, r: 9, color: "teal", fill: "solid" },
        ],
        animate: [
          { do: "along", target: "daten-hin", path: [[150, 480], [810, 480]], duration: 2.4, ease: "linear", loop: true },
          { do: "along", target: "daten-her", path: [[810, 480], [150, 480]], duration: 2.4, ease: "linear", loop: true, at: 1.2 },
        ],
        note: "SYN, SYN-ACK, ACK",
        quiz: { question: "Was schickt der Server nach dem SYN?", options: ["SYN-ACK", "ACK", "Die Daten"], answer: 1 },
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Warum reichen nicht zwei Schritte?",
    steps: [
      {
        id: "q1",
        say: "Nach zwei Schritten weiß der Server noch nicht, ob seine Antwort angekommen ist. Erst der dritte Schritt sagt es ihm.",
        draw: [{ type: "text", id: "q-info", x: 480, y: 470, text: "Beide müssen wissen: Der andere hört mich.", size: 20, color: "orange" }],
        highlight: ["q-info"],
      },
      { id: "q2", say: "Darum folgt jetzt noch das ACK.", hide: ["q-info"] },
    ],
  },
};

export const BROKEN_SCENE: unknown = {
  topic: "Kaputte Szene",
  steps: [
    {
      id: "s1",
      say: "Diese Szene enthält absichtlich Fehler. Der Player überspringt sie und spielt weiter.",
      draw: [
        { type: "rect", id: "a", x: 100, y: 100, w: 200, h: 80, text: "Heiles Rechteck" },
        { type: "hologramm", id: "x", glanz: 9 },
      ],
    },
    { id: "s2", say: "Diese Linie zeigt ins Leere, also wird sie weggelassen.", draw: [{ type: "line", id: "p", from: "a", to: "nirgendwo" }] },
    { id: "s2", say: "Diese Schritt-Nummer gab es schon. Auch das ist kein Problem.", hide: ["gibtsnicht"], highlight: ["auchnicht"], animate: [{ do: "zaubern", target: "a" }] },
    "kein Schritt",
    { id: "s5", say: "Auch eine kaputte Formel hält nichts auf.", draw: [{ type: "math", id: "f", x: 480, y: 300, latex: "\\frac{1}{" }, { type: "rect", id: "b", x: 600, y: 100, w: 200, h: 80, text: "Noch ein Rechteck" }] },
    { id: "s6", say: "Am Ende ist alles Heile zu sehen.", draw: [{ type: "line", id: "ok", from: "a", to: "b", arrow: "end", text: "geht" }] },
  ],
};

export const EXAMPLES: readonly Example[] = [http, bubblesort, binaersuche, pythagoras, funktion, pendel, wasserkreislauf, handshake];
