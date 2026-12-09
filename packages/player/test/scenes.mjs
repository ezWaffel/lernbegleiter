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
