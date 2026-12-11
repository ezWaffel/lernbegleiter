/** Absichtlich anstrengende Szenen für die Layout-Prüfung. */
const box = (id, label, group) => ({ type: "box", id, label, ...(group ? { group } : {}) });
const arrow = (id, from, to, label) => ({ type: "arrow", id, from, to, ...(label ? { label } : {}) });
const label = (id, text, near) => ({ type: "label", id, text, near });
const G = "Gruppe mit langem Titel";

export const STRESS = {
  topic: "Belastungsprobe",
  steps: [
    {
      id: "a",
      say: "Eins.",
      show: [
        box("n1", "Ein ziemlich langer Name für eine Box"),
        box("n2", "Donaudampfschifffahrtsgesellschaftskapitän"),
        arrow("e1", "n1", "n2", "eine lange Beschriftung am Pfeil"),
        label("l1", "ein längerer Hinweis direkt an dieser Box", "n1"),
        label("l2", "noch einer", "n1"),
      ],
    },
    {
      id: "b",
      say: "Zwei.",
      show: [
        box("n3", "Drei", G),
        box("n4", "Datenspeicher", G),
        arrow("e2", "n2", "n3", "hin"),
        arrow("e3", "n3", "n2", "zurück"),
        arrow("e4", "n3", "n4"),
        label("l3", "Text am Pfeil", "e2"),
        label("l9", "zur Gruppe", G),
      ],
    },
    {
      id: "c",
      say: "Drei.",
      show: [
        {
          type: "code",
          id: "c1",
          lang: "js",
          text: "for (let i = 0; i < liste.length - 1; i++) {\n  if (liste[i] > liste[i + 1]) tauschePlaetze(liste, i, i + 1);\n}",
          highlightLines: [2],
        },
        { type: "formula", id: "f1", latex: "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}" },
        label("l4", "am Code", "c1"),
        label("l5", "an der Formel", "f1"),
      ],
    },
    {
      id: "d",
      say: "Vier.",
      hide: ["c1", "n4"],
      show: [
        ...[8, 3, 9, 1, 7, 2].map((n) => box(`k${n}`, `${n}`, "Feld")),
        arrow("b1", "k8", "k9", "vergleicht diese"),
        arrow("b2", "k3", "k1", "und diese"),
        label("l6", "kleinster Wert bisher", "k1"),
        label("l7", "hier gerade", "k7"),
        arrow("z", "n3", "k9", "zeigt auf"),
      ],
    },
    {
      id: "e",
      say: "Fünf.",
      hide: ["b1", "b2"],
      show: [box("m1", "Allein"), box("m2", "Auch allein"), arrow("q1", "f1", "n1"), arrow("q2", "n1", "f1", "rechnet")],
    },
  ],
};

const devices = ["Handy", "Laptop", "Tablet"];
export const LIST = {
  topic: "Viele Elemente",
  steps: [
    { id: "a", say: "Eins.", show: ["Anna", "Bernd", "Clara", "Dieter", "Elisabeth"].map((n) => box(n, n, "Warteschlange")) },
    { id: "b", say: "Zwei.", show: devices.map((n) => box(n, n)) },
    { id: "c", say: "Drei.", show: [box("srv", "Server"), ...devices.map((n) => arrow(`p${n}`, n, "srv", `von ${n}`))] },
    {
      id: "d",
      say: "Vier.",
      show: [
        box("x1", "Datenbank"),
        arrow("w1", "srv", "x1", "SELECT"),
        arrow("w2", "x1", "srv", "Zeilen"),
        arrow("w3", "x1", "Handy", "Push"),
        label("t", "die Reihenfolge zählt", "Clara"),
      ],
    },
  ],
};

const long = "ein ziemlich langer Zelleninhalt, der umbrechen muss";
const wide = {
  type: "table",
  id: "t1",
  columns: ["Merkmal", "Variante A", "Variante B", "Variante C", "Variante D"],
  rows: [
    ["kurz", "1", "2", "3", "4"],
    [long, long, "x", long, "Donaudampfschifffahrtsgesellschaft"],
  ],
};
/** Tabellen: breit, mit Pfeilen, Beschriftungen und neben Code. */
export const TABLES = {
  topic: "Tabellen unter Last",
  steps: [
    { id: "a", say: "Eins.", show: [wide] },
    { id: "b", say: "Zwei.", show: [{ ...wide, rows: [...wide.rows, ["neu", "a", "b", "c", "d"]], highlightRows: [3], highlightColumns: [2] }, label("tl", "wächst nach unten", "t1")], highlight: ["t1"] },
    {
      id: "c",
      say: "Drei.",
      hide: ["tl"],
      show: [box("q", "Quelle"), arrow("tp", "q", "t1", "füllt"), { type: "code", id: "c2", lang: "sql", text: "SELECT *\nFROM tabelle;" }],
    },
    {
      id: "d",
      say: "Vier.",
      hide: ["t1"],
      show: [{ type: "table", id: "t2", columns: ["x", "x²"], rows: [["1", "1"], ["2", "4"], ["3", "9"]], highlightCells: [[3, 2]] }, label("t2l", "Quadrat", "t2")],
    },
  ],
};

/** Die neuen Bausteine unter Last: Symbole, Farbtöne, Sequenzdiagramm, Graph, Quiz. */
const people = [
  { id: "nutzer", label: "Nutzerin", icon: "person" },
  { id: "app", label: "App im Browser", icon: "browser" },
  { id: "auth", label: "Anmeldedienst", icon: "schloss" },
  { id: "db", label: "Datenbank", icon: "datenbank" },
];
const login = [
  { from: "nutzer", to: "app", label: "Name und Passwort" },
  { from: "app", to: "auth", label: "POST /login mit allen Daten" },
  { from: "auth", to: "db", label: "Nutzer suchen" },
  { from: "db", to: "auth", label: "gefunden", reply: true },
  { from: "auth", to: "auth", label: "Passwort prüfen" },
  { from: "auth", to: "app", label: "Token", reply: true },
  { from: "app", to: "nutzer", label: "Willkommen!", reply: true },
];
export const MODULES = {
  topic: "Neue Bausteine unter Last",
  steps: [
    {
      id: "a",
      say: "Symbole und Farbtöne.",
      show: [
        { type: "box", id: "ok", label: "Alles in Ordnung", icon: "ok", tone: "good" },
        { type: "box", id: "err", label: "Fehler beim Speichern der Datei", icon: "fehler", tone: "bad" },
        { type: "box", id: "warn", label: "Langsam", icon: "uhr", tone: "warn", group: "Zustände" },
        { type: "box", id: "info", label: "Hinweis", icon: "gibtsnicht", tone: "lila", group: "Zustände" },
        { type: "arrow", id: "x1", from: "ok", to: "err", label: "kippt" },
        { type: "arrow", id: "x2", from: "err", to: "warn" },
      ],
      highlight: ["err"],
    },
    {
      id: "b",
      say: "Ein langes Sequenzdiagramm.",
      hide: ["ok", "err", "Zustände"],
      show: [{ type: "sequence", id: "seq", participants: people, messages: login.slice(0, 3) }],
    },
    { id: "c", say: "Es wächst.", show: [{ type: "sequence", id: "seq", participants: people, messages: login, highlightMessages: [5] }] },
    {
      id: "d",
      say: "Ein Graph mit Polstelle.",
      hide: ["seq"],
      show: [
        {
          type: "plot",
          id: "p",
          x: [-4, 4],
          curves: [{ fn: "1/x", label: "1/x" }, { fn: "sin(x)", label: "Sinus" }, { fn: "0.25x^3 - x", label: "kubisch" }],
          points: [{ x: 0, y: 0, label: "Ursprung" }, { x: 2, curve: 3, label: "bei x = 2" }, { x: 99, label: "außerhalb" }],
        },
      ],
    },
    {
      id: "e",
      say: "Und ein Quiz.",
      show: [{ type: "plot", id: "p", x: [0, 10], y: [0, 5], curves: [{ fn: "sqrt(x)" }, { fn: "ln(x)" }] }],
      quiz: { question: "Welche Kurve wächst langsamer?", options: ["Wurzel", "Logarithmus"], answer: 2 },
    },
  ],
};
