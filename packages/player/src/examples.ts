/** Fertige Beispiel-Szenen zum Ausprobieren, jeweils mit einer Beispiel-Nachfrage. */
import type { Scene, SceneElement, SequenceElement, Step } from "./types.js";

export interface Example {
  key: string;
  scene: Scene;
  insert: { afterStepId: string; question: string; steps: Step[] };
}

const http: Example = {
  key: "http",
  scene: {
    topic: "Wie ein HTTP-Request abläuft",
    steps: [
      {
        id: "s1",
        say: "Stell dir vor, du tippst eine Adresse in deinen Browser und drückst auf Enter. Der Browser ist das Programm auf deinem Gerät.",
        show: [{ type: "box", id: "browser", label: "Browser", icon: "browser" }],
        highlight: ["browser"],
        note: "Alles beginnt bei dir",
      },
      {
        id: "s2",
        say: "Irgendwo anders steht ein zweiter Rechner, auf dem die Webseite liegt. Den nennen wir Server.",
        show: [{ type: "box", id: "server", label: "Server", icon: "server" }],
        highlight: ["server"],
      },
      {
        id: "s3",
        say: "Der Browser schickt dem Server jetzt eine Anfrage. Darin steht, was er haben möchte: die Startseite.",
        show: [{ type: "arrow", id: "anfrage", from: "browser", to: "server", label: "GET /index.html" }],
        highlight: ["anfrage"],
        note: "Die Anfrage heißt Request",
      },
      {
        id: "s4",
        say: "So eine Anfrage ist einfach nur Text. In der ersten Zeile steht, was passieren soll, darunter ein paar Angaben dazu.",
        show: [
          {
            type: "code",
            id: "text",
            lang: "http",
            text: "GET /index.html HTTP/1.1\nHost: beispiel.de\nAccept: text/html",
            highlightLines: [1],
          },
        ],
      },
      {
        id: "s5",
        say: "Der Server liest das und sucht die passende Datei heraus. Das dauert meist nur ein paar Millisekunden.",
        hide: ["text"],
        show: [{ type: "label", id: "sucht", text: "sucht index.html", near: "server" }],
        highlight: ["server"],
      },
      {
        id: "s6",
        say: "Dann kommt die Antwort zurück. Zweihundert bedeutet: alles in Ordnung, hier ist deine Seite.",
        hide: ["anfrage", "sucht"],
        show: [{ type: "arrow", id: "antwort", from: "server", to: "browser", label: "200 OK" }],
        highlight: ["antwort"],
        note: "Die Antwort heißt Response",
      },
      {
        id: "s7",
        say: "Der Browser baut aus der Antwort die Seite zusammen, die du siehst. Für jedes Bild und jede Schrift läuft dasselbe Spiel noch einmal.",
        hide: ["antwort"],
        show: [{ type: "label", id: "zeigt", text: "zeigt die Seite an", near: "browser" }],
        highlight: ["browser"],
        note: "Anfrage hin, Antwort zurück - das ist HTTP",
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Warte, was heißt GET?",
    steps: [
      {
        id: "q1",
        say: "Gute Frage. Get ist das englische Wort für holen. Der Browser sagt damit: Gib mir bitte diese Seite.",
        show: [{ type: "label", id: "get", text: "GET = bitte hol mir das", near: "anfrage" }],
        highlight: ["anfrage"],
      },
      {
        id: "q2",
        say: "Das Gegenstück heißt Post. Damit schickt der Browser selbst etwas hin, zum Beispiel ein ausgefülltes Formular.",
        hide: ["get"],
        show: [{ type: "label", id: "post", text: "POST = hier, nimm das", near: "server" }],
        highlight: ["server"],
        note: "GET holt, POST schickt",
      },
      {
        id: "q3",
        say: "Für unsere Startseite reicht das Holen. Also zurück zu unserer Anfrage.",
        hide: ["post"],
        highlight: ["anfrage"],
      },
    ],
  },
};

const cell = (n: number) => ({ type: "box" as const, id: `z${n}`, label: String(n), group: "Liste" });

const bubblesort: Example = {
  key: "bubblesort",
  scene: {
    topic: "Bubblesort",
    steps: [
      {
        id: "s1",
        say: "Wir haben vier Zahlen, und die stehen durcheinander. Bubblesort bringt sie der Größe nach in Ordnung.",
        show: [cell(5), cell(1), cell(4), cell(2)],
        note: "Ziel: von klein nach groß",
      },
      {
        id: "s2",
        say: "Die Regel ist ganz einfach. Schau dir immer zwei Nachbarn an. Wir beginnen ganz links mit der Fünf und der Eins.",
        show: [{ type: "arrow", id: "vergleich", from: "z5", to: "z1", label: "größer?" }],
        highlight: ["z5", "z1"],
      },
      {
        id: "s3",
        say: "Fünf ist größer als eins, also steht das Paar falsch herum. Die beiden tauschen ihre Plätze.",
        hide: ["vergleich"],
        show: [cell(1), cell(5)],
        highlight: ["z5", "z1"],
        note: "Falsch herum: tauschen",
      },
      {
        id: "s4",
        say: "Weiter geht es mit dem nächsten Paar, Fünf und Vier. Wieder ist die linke Zahl größer, also wird wieder getauscht.",
        show: [cell(4), cell(5)],
        highlight: ["z5", "z4"],
      },
      {
        id: "s5",
        say: "Und noch einmal: Fünf und Zwei. Auch die beiden tauschen.",
        show: [cell(2), cell(5)],
        highlight: ["z5", "z2"],
      },
      {
        id: "s6",
        say: "Jetzt ist die größte Zahl ganz rechts angekommen. Sie ist nach oben gestiegen wie eine Luftblase im Wasser. Daher der Name.",
        show: [{ type: "label", id: "fertig5", text: "fertig", near: "z5" }],
        highlight: ["z5"],
        note: "Bubble heißt Blase",
      },
      {
        id: "s7",
        say: "Im zweiten Durchgang fangen wir wieder links an. Eins und Vier stehen richtig, da passiert nichts.",
        highlight: ["z1", "z4"],
      },
      {
        id: "s8",
        say: "Vier und Zwei stehen falsch herum. Also tauschen.",
        show: [cell(2), cell(4)],
        highlight: ["z2", "z4"],
      },
      {
        id: "s9",
        say: "Im nächsten Durchgang muss nichts mehr getauscht werden. Daran erkennt der Algorithmus, dass er fertig ist.",
        hide: ["fertig5"],
        show: [{ type: "label", id: "sortiert", text: "sortiert", near: "Liste" }],
        note: "Kein Tausch mehr: fertig",
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Warum vergleicht man immer nur Nachbarn?",
    steps: [
      {
        id: "q1",
        say: "Weil es so am einfachsten ist. Man muss sich nie mehr als zwei Zahlen gleichzeitig merken, so wie hier die Eins und die Fünf.",
        show: [{ type: "arrow", id: "nachbar", from: "z1", to: "z5", label: "nur diese zwei" }],
        highlight: ["z1", "z5"],
      },
      {
        id: "q2",
        say: "Der Preis dafür ist Tempo: Bei vielen Zahlen braucht man sehr viele Vergleiche. Gut, weiter mit unserem Durchgang.",
        hide: ["nachbar"],
        note: "Einfach, aber langsam",
      },
    ],
  },
};

const pythagoras: Example = {
  key: "pythagoras",
  scene: {
    topic: "Der Satz des Pythagoras",
    steps: [
      {
        id: "s1",
        say: "Nimm ein Dreieck, in dem eine Ecke ein rechter Winkel ist. Die beiden Seiten an diesem Winkel heißen Katheten.",
        show: [
          { type: "box", id: "a", label: "a", group: "Katheten" },
          { type: "box", id: "b", label: "b", group: "Katheten" },
        ],
      },
      {
        id: "s2",
        say: "Die dritte Seite liegt dem rechten Winkel gegenüber. Sie ist die längste und heißt Hypotenuse.",
        show: [{ type: "box", id: "c", label: "c", group: "Hypotenuse" }],
        highlight: ["c"],
        note: "c ist immer die längste Seite",
      },
      {
        id: "s3",
        say: "Der Satz des Pythagoras verbindet die drei. A Quadrat plus b Quadrat ist c Quadrat.",
        show: [{ type: "formula", id: "satz", latex: "a^2 + b^2 = c^2" }],
        highlight: ["satz"],
      },
      {
        id: "s4",
        say: "Probieren wir es mit Zahlen. Die eine Kathete ist drei lang, die andere vier.",
        show: [
          { type: "box", id: "a", label: "a = 3", group: "Katheten" },
          { type: "box", id: "b", label: "b = 4", group: "Katheten" },
        ],
        highlight: ["a", "b"],
      },
      {
        id: "s5",
        say: "Drei mal drei ist neun, vier mal vier ist sechzehn. Zusammen macht das fünfundzwanzig.",
        show: [{ type: "formula", id: "satz", latex: "3^2 + 4^2 = 9 + 16 = 25" }],
        highlight: ["satz"],
      },
      {
        id: "s6",
        say: "Fünfundzwanzig ist c Quadrat. Die Wurzel daraus ist fünf, und damit kennen wir die lange Seite.",
        show: [
          { type: "formula", id: "satz", latex: "c = \\sqrt{25} = 5" },
          { type: "box", id: "c", label: "c = 5", group: "Hypotenuse" },
        ],
        highlight: ["c", "satz"],
        note: "3, 4 und 5 passen genau zusammen",
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Was bedeutet Quadrat?",
    steps: [
      {
        id: "q1",
        say: "A Quadrat heißt einfach a mal a. Es ist die Fläche eines Quadrats, dessen Seite a lang ist.",
        show: [{ type: "formula", id: "quadrat", latex: "a^2 = a \\cdot a" }],
        highlight: ["quadrat"],
      },
      {
        id: "q2",
        say: "Der Satz sagt also: Die beiden kleinen Quadrate sind zusammen genau so groß wie das große.",
        hide: ["quadrat"],
        highlight: ["satz"],
      },
    ],
  },
};

const FAK = "def fak(n):\n    if n == 1:\n        return 1\n    return n * fak(n - 1)";

const rekursion: Example = {
  key: "rekursion",
  scene: {
    topic: "Rekursion am Beispiel der Fakultät",
    steps: [
      {
        id: "s1",
        say: "Eine rekursive Funktion ist eine Funktion, die sich selbst aufruft. Das klingt verrückt, funktioniert aber wunderbar.",
        show: [{ type: "code", id: "code", lang: "python", text: FAK }],
      },
      {
        id: "s2",
        say: "Wir wollen die Fakultät von drei, also drei mal zwei mal eins. Der erste Aufruf bekommt die Drei.",
        show: [{ type: "box", id: "f3", label: "fak(3)" }],
        highlight: ["f3"],
      },
      {
        id: "s3",
        say: "Drei ist nicht eins, also landen wir in der letzten Zeile. Die Funktion ruft sich selbst auf, jetzt mit zwei.",
        show: [
          { type: "code", id: "code", lang: "python", text: FAK, highlightLines: [4] },
          { type: "box", id: "f2", label: "fak(2)" },
          { type: "arrow", id: "r1", from: "f3", to: "f2", label: "ruft auf" },
        ],
        highlight: ["f2"],
      },
      {
        id: "s4",
        say: "Und gleich noch einmal, diesmal mit eins.",
        show: [
          { type: "box", id: "f1", label: "fak(1)" },
          { type: "arrow", id: "r2", from: "f2", to: "f1", label: "ruft auf" },
        ],
        highlight: ["f1"],
      },
      {
        id: "s5",
        say: "Hier greift die Abbruchbedingung. Bei eins wird nicht weiter aufgerufen, sondern einfach eins zurückgegeben.",
        show: [{ type: "code", id: "code", lang: "python", text: FAK, highlightLines: [2, 3] }],
        highlight: ["f1"],
        note: "Ohne Abbruch liefe es endlos",
      },
      {
        id: "s6",
        say: "Jetzt geht es rückwärts. Die Eins wandert zurück, dort wird zwei mal eins gerechnet.",
        hide: ["r2"],
        show: [{ type: "arrow", id: "z2", from: "f1", to: "f2", label: "1" }],
        highlight: ["z2", "f2"],
      },
      {
        id: "s7",
        say: "Das Ergebnis zwei wandert zur Drei, und drei mal zwei ist sechs. Fertig.",
        hide: ["r1"],
        show: [
          { type: "arrow", id: "z1", from: "f2", to: "f3", label: "2" },
          { type: "label", id: "erg", text: "Ergebnis: 6", near: "f3" },
        ],
        highlight: ["f3"],
        note: "3 · 2 · 1 = 6",
      },
    ],
  },
  insert: {
    afterStepId: "s4",
    question: "Was passiert ohne die Abbruchbedingung?",
    steps: [
      {
        id: "q1",
        say: "Dann ginge es mit null weiter, dann mit minus eins, und immer so fort. Irgendwann ist der Speicher voll und das Programm stürzt ab.",
        show: [
          { type: "box", id: "f0", label: "fak(0) ..." },
          { type: "arrow", id: "r3", from: "f1", to: "f0", label: "endlos" },
        ],
        highlight: ["f0"],
        note: "Das nennt man Stack Overflow",
      },
      { id: "q2", say: "Genau deshalb gibt es die Zeile, die wir uns jetzt anschauen.", hide: ["f0"], highlight: ["code"] },
    ],
  },
};

const cache: Example = {
  key: "cache",
  scene: {
    topic: "Warum Caches Webseiten schnell machen",
    steps: [
      {
        id: "s1",
        say: "Ein Besucher ruft eine Seite auf. Im Rechenzentrum nimmt der Webserver die Anfrage entgegen.",
        show: [
          { type: "box", id: "besucher", label: "Besucher", icon: "person" },
          { type: "box", id: "web", label: "Webserver", group: "Rechenzentrum", icon: "server" },
          { type: "arrow", id: "a1", from: "besucher", to: "web", label: "Seite bitte" },
        ],
        highlight: ["web"],
      },
      {
        id: "s2",
        say: "Die Inhalte liegen in einer Datenbank. Sie zu fragen ist gründlich, aber langsam.",
        show: [
          { type: "box", id: "db", label: "Datenbank", group: "Rechenzentrum", icon: "datenbank", tone: "warn" },
          { type: "arrow", id: "a2", from: "web", to: "db", label: "fragt, 200 ms" },
        ],
        highlight: ["a2"],
      },
      {
        id: "s3",
        say: "Darum stellt man einen Zwischenspeicher daneben, den Cache. Er merkt sich Antworten, die oft gebraucht werden.",
        show: [
          { type: "box", id: "cache", label: "Cache", group: "Rechenzentrum", icon: "blitz", tone: "good" },
          { type: "label", id: "ram", text: "liegt im Arbeitsspeicher", near: "cache" },
        ],
        highlight: ["cache"],
      },
      {
        id: "s4",
        say: "Beim nächsten Besucher fragt der Webserver zuerst den Cache. Der antwortet fast sofort.",
        show: [{ type: "arrow", id: "a3", from: "web", to: "cache", label: "fragt, 1 ms" }],
        highlight: ["a3"],
        note: "Treffer im Cache: sehr schnell",
      },
      {
        id: "s5",
        say: "Die Datenbank hat dann gar nichts zu tun. Das spart Zeit und schont sie für die wichtigen Fragen.",
        hide: ["a2", "ram"],
        show: [{ type: "label", id: "ruhe", text: "hat Pause", near: "db" }],
        highlight: ["db"],
      },
      {
        id: "s6",
        say: "Schwierig wird es nur, wenn sich die Daten ändern. Dann muss der Cache seine alte Antwort vergessen.",
        hide: ["ruhe"],
        show: [{ type: "arrow", id: "a4", from: "db", to: "cache", label: "bitte vergessen" }],
        highlight: ["a4"],
        note: "Veraltete Antworten sind das Problem",
      },
    ],
  },
  insert: {
    afterStepId: "s4",
    question: "Und wenn der Cache die Antwort nicht kennt?",
    steps: [
      {
        id: "q1",
        say: "Dann fragt der Webserver doch die Datenbank. Die Antwort legt er danach gleich im Cache ab, für den nächsten Besucher.",
        show: [{ type: "label", id: "miss", text: "Fehltreffer: hier nachfragen", near: "db" }],
        highlight: ["a2", "db"],
      },
      { id: "q2", say: "Langsam ist also nur der erste. Alle danach profitieren davon.", hide: ["miss"], highlight: ["cache"] },
    ],
  },
};

const tcpUdp: Example = {
  key: "tcp-udp",
  scene: {
    topic: "TCP und UDP im Vergleich",
    steps: [
      {
        id: "s1",
        say: "Im Internet gibt es zwei große Arten, Daten zu verschicken: TCP und UDP. Wir vergleichen sie Punkt für Punkt.",
        show: [{ type: "table", id: "vgl", columns: ["", "TCP", "UDP"], rows: [["Verbindung", "wird aufgebaut", "keine"]] }],
        note: "Zwei Protokolle, gleiche Fragen",
      },
      {
        id: "s2",
        say: "TCP baut zuerst eine Verbindung auf, wie ein Telefonat. UDP schickt einfach los, wie eine Postkarte.",
        show: [{ type: "table", id: "vgl", columns: ["", "TCP", "UDP"], rows: [["Verbindung", "wird aufgebaut", "keine"]], highlightRows: [1] }],
      },
      {
        id: "s3",
        say: "Geht bei TCP ein Paket verloren, wird es neu geschickt. Bei UDP ist es einfach weg.",
        show: [
          {
            type: "table",
            id: "vgl",
            columns: ["", "TCP", "UDP"],
            rows: [["Verbindung", "wird aufgebaut", "keine"], ["Zustellung", "garantiert", "ohne Gewähr"]],
            highlightRows: [2],
          },
        ],
      },
      {
        id: "s4",
        say: "TCP liefert die Pakete außerdem in der richtigen Reihenfolge ab. Bei UDP kann sich das mischen.",
        show: [
          {
            type: "table",
            id: "vgl",
            columns: ["", "TCP", "UDP"],
            rows: [["Verbindung", "wird aufgebaut", "keine"], ["Zustellung", "garantiert", "ohne Gewähr"], ["Reihenfolge", "bleibt erhalten", "kann sich mischen"]],
            highlightRows: [3],
          },
        ],
      },
      {
        id: "s5",
        say: "Dafür ist UDP schneller, weil es auf nichts wartet. Genau das ist sein großer Vorteil.",
        show: [
          {
            type: "table",
            id: "vgl",
            columns: ["", "TCP", "UDP"],
            rows: [
              ["Verbindung", "wird aufgebaut", "keine"],
              ["Zustellung", "garantiert", "ohne Gewähr"],
              ["Reihenfolge", "bleibt erhalten", "kann sich mischen"],
              ["Tempo", "langsamer", "schneller"],
            ],
            highlightCells: [[4, 3]],
          },
        ],
        note: "UDP: schnell statt sicher",
      },
      {
        id: "s6",
        say: "TCP nimmt man, wenn alles ankommen muss, zum Beispiel bei Webseiten und E-Mails.",
        show: [
          {
            type: "table",
            id: "vgl",
            columns: ["", "TCP", "UDP"],
            rows: [
              ["Verbindung", "wird aufgebaut", "keine"],
              ["Zustellung", "garantiert", "ohne Gewähr"],
              ["Reihenfolge", "bleibt erhalten", "kann sich mischen"],
              ["Tempo", "langsamer", "schneller"],
              ["Typisch für", "Webseiten, E-Mail", "Videoanrufe, Spiele"],
            ],
            highlightColumns: [2],
          },
        ],
      },
      {
        id: "s7",
        say: "UDP nimmt man, wenn Tempo wichtiger ist als jedes einzelne Paket. Bei einem Videoanruf fällt ein fehlendes Bild kaum auf.",
        show: [
          {
            type: "table",
            id: "vgl",
            columns: ["", "TCP", "UDP"],
            rows: [
              ["Verbindung", "wird aufgebaut", "keine"],
              ["Zustellung", "garantiert", "ohne Gewähr"],
              ["Reihenfolge", "bleibt erhalten", "kann sich mischen"],
              ["Tempo", "langsamer", "schneller"],
              ["Typisch für", "Webseiten, E-Mail", "Videoanrufe, Spiele"],
            ],
            highlightColumns: [3],
          },
        ],
        note: "Sicher oder schnell: je nach Aufgabe",
      },
    ],
  },
  insert: {
    afterStepId: "s4",
    question: "Warum kann sich die Reihenfolge bei UDP mischen?",
    steps: [
      {
        id: "q1",
        say: "Jedes Paket sucht sich seinen eigenen Weg durchs Netz. Ein späteres kann einen kürzeren Weg finden und das frühere überholen.",
        show: [{ type: "label", id: "ueberholen", text: "Pakete können sich überholen", near: "vgl" }],
        highlight: ["vgl"],
      },
      { id: "q2", say: "TCP nummeriert die Pakete und sortiert sie beim Empfänger wieder. UDP macht das nicht.", hide: ["ueberholen"] },
    ],
  },
};

/** Absichtlich fehlerhaft: zeigt, dass nichts abstürzt. */
const P = [
  { id: "client", label: "Client", icon: "computer" },
  { id: "server", label: "Server", icon: "server" },
];
const SYN = { from: "client", to: "server", label: "SYN" };
const SYNACK = { from: "server", to: "client", label: "SYN-ACK", reply: true };
const ACK = { from: "client", to: "server", label: "ACK" };
const DATA = { from: "client", to: "server", label: "GET /index.html" };
const seq = (messages: SequenceElement["messages"], highlightMessages?: number[]): SceneElement => ({
  type: "sequence",
  id: "hs",
  participants: P,
  messages,
  ...(highlightMessages ? { highlightMessages } : {}),
});

const handshake: Example = {
  key: "handshake",
  scene: {
    topic: "Der TCP-Handshake",
    steps: [
      {
        id: "s1",
        say: "Bevor zwei Rechner über TCP Daten austauschen, begrüßen sie sich. Links der Client, rechts der Server, und die Zeit läuft nach unten.",
        show: [seq([])],
        note: "Zeit läuft von oben nach unten",
      },
      {
        id: "s2",
        say: "Zuerst schickt der Client ein SYN. Das heißt so viel wie: Ich möchte mich verbinden, hier ist meine Startnummer.",
        show: [seq([SYN], [1])],
      },
      {
        id: "s3",
        say: "Der Server antwortet mit SYN-ACK. Er bestätigt die Nummer des Clients und schickt seine eigene mit.",
        show: [seq([SYN, SYNACK], [2])],
      },
      {
        id: "s4",
        say: "Zum Schluss bestätigt der Client mit ACK. Jetzt wissen beide, dass der andere sie hört.",
        show: [seq([SYN, SYNACK, ACK], [3])],
        note: "Drei Nachrichten: SYN, SYN-ACK, ACK",
      },
      {
        id: "s5",
        say: "Erst danach fließen die eigentlichen Daten, zum Beispiel eine Anfrage nach einer Webseite.",
        show: [seq([SYN, SYNACK, ACK, DATA], [4])],
      },
      {
        id: "s6",
        say: "Teste dich kurz selbst. Wähle die richtige Antwort.",
        show: [seq([SYN, SYNACK, ACK, DATA])],
        quiz: {
          question: "Was schickt der Server als Antwort auf das SYN?",
          options: ["ACK", "SYN-ACK", "Gleich die Webseite", "Nichts"],
          answer: 2,
          explain: "Er bestätigt die Anfrage und schickt seine eigene Startnummer mit.",
        },
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Wozu die Startnummern?",
    steps: [
      {
        id: "q1",
        say: "Mit den Nummern zählen beide ihre Pakete. So merkt der Empfänger, wenn eins fehlt oder in falscher Reihenfolge kommt.",
        show: [{ type: "label", id: "nr", text: "Nummern zum Mitzählen", near: "hs" }],
        highlight: ["hs"],
      },
      { id: "q2", say: "Darum tauschen sie die Nummern gleich zu Beginn aus.", hide: ["nr"] },
    ],
  },
};

const funktion: Example = {
  key: "funktion",
  scene: {
    topic: "Nullstellen einer Parabel",
    steps: [
      {
        id: "s1",
        say: "Hier siehst du die Funktion f von x gleich x Quadrat minus zwei. Ihr Graph ist eine nach oben geöffnete Parabel.",
        show: [{ type: "plot", id: "g", x: [-3, 3], curves: [{ fn: "x^2 - 2", label: "f(x) = x² − 2" }] }],
        note: "Eine Parabel",
      },
      {
        id: "s2",
        say: "Der tiefste Punkt liegt bei x gleich null. Dort hat die Funktion den Wert minus zwei.",
        show: [{ type: "plot", id: "g", x: [-3, 3], curves: [{ fn: "x^2 - 2", label: "f(x) = x² − 2" }], points: [{ x: 0, label: "Scheitel" }] }],
        highlight: ["g"],
      },
      {
        id: "s3",
        say: "Nullstellen sind die Stellen, an denen der Graph die x-Achse schneidet. Hier sind es zwei, bei plus und minus Wurzel zwei.",
        show: [
          { type: "plot", id: "g", x: [-3, 3], curves: [{ fn: "x^2 - 2", label: "f(x) = x² − 2" }], points: [{ x: -1.414, label: "−√2" }, { x: 1.414, label: "√2" }] },
          { type: "formula", id: "f", latex: "x^2 - 2 = 0 \\Rightarrow x = \\pm\\sqrt{2}" },
        ],
        note: "f(x) = 0 heißt: Nullstelle",
      },
      {
        id: "s4",
        say: "Zum Vergleich die Parabel x Quadrat plus eins. Sie liegt ganz über der Achse und hat deshalb keine Nullstelle.",
        hide: ["f"],
        show: [
          {
            type: "plot",
            id: "g",
            x: [-3, 3],
            curves: [
              { fn: "x^2 - 2", label: "f(x) = x² − 2" },
              { fn: "x^2 + 1", label: "g(x) = x² + 1" },
            ],
          },
        ],
      },
      {
        id: "s5",
        say: "Eine kurze Frage zum Schluss.",
        quiz: {
          question: "Wie viele Nullstellen hat g(x) = x² + 1?",
          options: ["Keine", "Eine", "Zwei"],
          answer: 1,
          explain: "x² ist nie negativ, also ist x² + 1 immer mindestens 1.",
        },
      },
    ],
  },
  insert: {
    afterStepId: "s3",
    question: "Warum genau zwei?",
    steps: [
      {
        id: "q1",
        say: "Weil sowohl Wurzel zwei als auch minus Wurzel zwei zum Quadrat genau zwei ergeben. Die Parabel ist symmetrisch.",
        highlight: ["g"],
      },
    ],
  },
};

export const BROKEN_SCENE: unknown = {
  topic: "Kaputte Szene",
  steps: [
    {
      id: "s1",
      say: "Diese Szene enthält absichtlich Fehler. Der Player überspringt sie und spielt weiter.",
      show: [
        { type: "box", id: "a", label: "Heile Box" },
        { type: "hologramm", id: "x", glanz: 9 },
      ],
    },
    { id: "s2", say: "Dieser Pfeil zeigt ins Leere, also wird er weggelassen.", show: [{ type: "arrow", id: "p", from: "a", to: "nirgendwo" }] },
    { id: "s2", say: "Diese Schritt-Nummer gab es schon. Auch das ist kein Problem.", hide: ["gibtsnicht"], highlight: ["auchnicht"] },
    "kein Schritt",
    { id: "s5", say: "Auch eine kaputte Formel hält nichts auf.", show: [{ type: "formula", id: "f", latex: "\\frac{1}{" }, { type: "box", id: "b", label: "Noch eine Box" }] },
    { id: "s6", say: "Am Ende ist alles Heile zu sehen.", show: [{ type: "arrow", id: "ok", from: "a", to: "b", label: "geht" }] },
  ],
};

export const EXAMPLES: readonly Example[] = [http, bubblesort, pythagoras, rekursion, cache, tcpUdp, handshake, funktion];
