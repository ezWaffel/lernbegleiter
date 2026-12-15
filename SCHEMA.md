# Das Szenen-Format

Eine Szene ist JSON. Claude schreibt es, der Player zeichnet es auf eine freie Zeichenfläche, bewegt es
und spricht dazu. Claude legt Formen an Koordinaten ab und sagt, wie sie sich bewegen: Pakete wandern über
Leitungen, Zahlen tauschen die Plätze, Kurven verformen sich, Pendel schwingen. So passt die Darstellung zu
jedem Fach, von Informatik über Mathe bis zu Physik und Netzwerken.

Die verbindliche Fassung steht in `packages/player/src/schema.ts` (Zod). Was Claude als
Werkzeug-Schema sieht, wird daraus erzeugt, samt aller Beschreibungen und Beispiele. Bereinigt, geplant und
geprüft wird in `packages/player/src/canvas.ts`, gezeichnet in `packages/player/src/canvas-renderer.ts`
(SVG, Bewegungen mit GSAP). Beispiele aus allen Fächern stehen in `packages/player/src/examples.ts`.

## Szene

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `topic` | ja | Titel der Erklärung, höchstens 80 Zeichen |
| `steps` | ja | 4 bis 20 Schritte in Reihenfolge |

## Schritt

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `id` | ja | kurz und eindeutig, z. B. `"s1"` |
| `say` | ja | wird vorgelesen: 1-3 Sätze gesprochene Sprache, keine Sonderzeichen |
| `draw` | nein | Formen, die neu erscheinen oder sich ändern (gleiche `id`), höchstens 40 |
| `animate` | nein | Bewegungen in diesem Schritt, höchstens 24 |
| `hide` | nein | IDs, die zu Beginn des Schritts verschwinden (Linien an ihnen mit) |
| `highlight` | nein | IDs, die in **diesem** Schritt leuchten |
| `note` | nein | Merksatz unten im Bild, höchstens 60 Zeichen, gilt für **diesen** Schritt |
| `quiz` | nein | eine Verständnisfrage nach dem Vorlesen (siehe unten) |

Das Bild baut sich auf: Was einmal gezeichnet wurde, bleibt stehen, bis es mit `hide` verschwindet. Was
sich bewegt hat, bleibt dort, wo die Bewegung endet.

## Die Zeichenfläche

960 breit, 540 hoch, `x` nach rechts, `y` nach **unten**, `(0, 0)` oben links. Der Player skaliert sie auf
die verfügbare Breite. Der Prüfer meldet Formen, die über den Rand ragen, und Texte, die sich überdecken.

## Formen

```json
{ "type": "rect",    "id": "paket", "x": 200, "y": 220, "w": 120, "h": 44, "text": "GET /", "color": "blue", "fill": "solid" }
{ "type": "circle",  "id": "knoten", "x": 480, "y": 270, "r": 30, "text": "A" }
{ "type": "ellipse", "id": "wolke", "x": 270, "y": 110, "rx": 110, "ry": 45, "text": "Wolke", "color": "gray" }
{ "type": "line",    "id": "kabel", "from": "browser", "to": "server", "arrow": "end", "bend": 0.3, "text": "Anfrage" }
{ "type": "path",    "id": "fluss", "points": [[700, 360], [640, 420], [440, 445]], "smooth": true, "arrow": "end" }
{ "type": "polygon", "id": "dreieck", "points": [[290, 333], [466, 333], [290, 201]] }
{ "type": "arc",     "id": "alpha", "x": 290, "y": 333, "r": 30, "start": 0, "end": 90, "fill": "light", "text": "α" }
{ "type": "text",    "id": "zaehler", "x": 480, "y": 420, "text": "Dauer: {} ms", "value": 0, "size": 24 }
{ "type": "math",    "id": "satz", "x": 780, "y": 190, "latex": "a^2 + b^2 = c^2", "size": 36 }
{ "type": "icon",    "id": "server", "name": "server", "x": 810, "y": 250, "size": 90, "color": "teal" }
{ "type": "code",    "id": "c1", "x": 330, "y": 330, "text": "GET / HTTP/1.1\nHost: beispiel.de", "highlightLines": [1] }
{ "type": "table",   "id": "vgl", "x": 300, "y": 120, "columns": ["", "TCP", "UDP"], "rows": [["Tempo", "langsamer", "schneller"]] }
{ "type": "axes",    "id": "ks", "x": 70, "y": 40, "w": 520, "h": 460, "xRange": [-4, 4], "yRange": [-2, 8], "grid": true }
{ "type": "curve",   "id": "f", "in": "ks", "fn": "a*(x-d)^2+c", "params": { "a": 1, "d": 0, "c": 0 }, "text": "f" }
{ "type": "point",   "id": "p", "in": "ks", "on": "f", "x": -2.5, "y": 0, "text": "P" }
{ "type": "spring",  "id": "feder", "from": [100, 80], "to": "masse", "coils": 10 }
{ "type": "group",   "id": "pendel", "x": 300, "y": 80, "children": [
  { "type": "line", "id": "faden", "from": [0, 0], "to": [0, 260] },
  { "type": "circle", "id": "kugel", "x": 0, "y": 260, "r": 28, "fill": "solid" } ] }
```

- **rect, circle, ellipse, polygon**: Flächen, optional mit `text` in der Mitte (bricht um, wird bei Bedarf kleiner).
- **line**: Enden als `[x, y]` oder als ID einer Form; dann sitzt das Ende an deren Rand und folgt jeder Bewegung.
- **path**: Linienzug durch Punkte, auch als Bahn für `along`.
- **arc**: Bogen oder Winkelmarkierung, Winkel mathematisch (0 = rechts, 90 = oben).
- **text**: freier Text; mit `value` steht die Zahl für `{}` und kann mit `count` zählen.
- **math**: LaTeX ohne Dollarzeichen, KaTeX-Umfang. Im JSON Backslashes verdoppeln.
- **icon**: Symbol aus der festen Liste in `packages/player/src/icons.ts` (Lucide, ISC-Lizenz), z. B. `server`,
  `datenbank`, `browser`, `computer`, `person`, `zahnrad`, `sonne`, `wasser`, `thermometer`, `atom`, `dna`.
- **code, table**: Code mit markierten Zeilen, kleine Tabelle mit markierten Zeilen, Spalten oder Zellen.
- **axes, curve, point**: Koordinatensystem, Funktionsgraph (Term mit Parametern), Punkt (auch auf einer Kurve).
  Formen mit `in: "<axes-id>"` stehen in dessen Einheiten.
- **spring**: Feder, die sich mit ihren Enden dehnt und staucht.
- **group**: Formen, die sich gemeinsam bewegen und um den Ursprung der Gruppe drehen.

Für alle Formen optional: `color` (`ink`, `gray`, `blue`, `green`, `red`, `orange`, `yellow`, `purple`,
`teal`, `pink`, `accent`, `paper` oder `#rrggbb`; die Namen passen sich hellem und dunklem Design an),
`fill` (`light`, `solid`, `none`), `stroke`, `dash`, `opacity`, `rotate`, `scale`, `pivot`, `enter`
(`fade`, `draw`, `grow`, `pop`, `none`), `sentence` (erscheint mit diesem Satz von `say`) und `at`
(Sekunden danach).

## Bewegungen

```json
{ "do": "along", "target": "paket", "path": "kabel", "sentence": 2, "duration": 2 }
{ "do": "swap", "target": "c0", "with": "c1" }
{ "do": "change", "target": "f", "to": { "params": { "a": 3 } } }
{ "do": "rotate", "target": "pendel", "to": -35, "duration": 1.4, "ease": "sine", "loop": true, "yoyo": true }
{ "do": "count", "target": "zaehler", "to": 85 }
```

| `do` | Was passiert |
|---|---|
| `move` | an `to: [x, y]` oder um `by: [dx, dy]` |
| `rotate`, `scale`, `fade`, `color` | auf den Wert `to` (bei `rotate` auch `by`) |
| `change` | beliebige Felder weich ändern: Größe, Text, Kurvenparameter, markierte Code-Zeilen … |
| `along` | entlang einer Linie, eines Wegs, Kreises, einer Kurve oder Punkte, mit `turn` in Fahrtrichtung |
| `swap` | zwei Formen tauschen im Bogen die Plätze |
| `count` | die Zahl eines Texts zählt hoch oder herunter |
| `draw`, `erase` | Umriss zeichnet sich bzw. verschwindet rückwärts |
| `pulse`, `shake` | kurz größer bzw. wackeln, danach wie vorher |
| `stop` | beendet Schleifen auf der Form |

Zeit: Jede Bewegung startet mit dem Satz `sentence` (ab 1) des `say`-Texts, nachdem dessen neue Formen
erschienen sind, plus `at` Sekunden. `duration` und `ease` (`smooth`, `linear`, `in`, `out`, `sine`,
`bounce`, `elastic`, `back`) steuern den Verlauf, `times` und `yoyo` wiederholen. Mit `loop` läuft eine
Bewegung endlos weiter, auch über die folgenden Schritte, bis `stop`, eine neue Bewegung derselben Art
oder `hide`. Mehrere Ziele laufen mit `stagger` versetzt.

Der Player wartet am Ende eines Schritts, bis die Bewegungen fertig sind. Pausieren hält alles an, Springen
zeigt den fertigen Zustand des Schritts, und wer "Bewegung reduzieren" eingestellt hat, sieht gleich das Ende.

## Quiz

Ein Schritt darf eine Verständnisfrage haben. Der Player liest `say` vor, stellt dann die Frage und wartet,
bis der Lernende eine Antwort anklickt (oder 1-4 bzw. A-D drückt). "Weiter" oder die Leertaste überspringt.

```json
{ "id": "s8", "say": "Teste dich kurz selbst.",
  "quiz": { "question": "Was schickt der Server auf ein SYN?", "options": ["ACK", "SYN-ACK", "Nichts"],
            "answer": 2, "explain": "Er bestätigt und schickt seine eigene Startnummer mit." } }
```

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `question` | ja | die Frage, kurz und eindeutig |
| `options` | ja | 2 bis 4 kurze Antworten |
| `answer` | ja | Nummer der richtigen Antwort, ab 1 gezählt |
| `explain` | nein | ein Satz, warum, erscheint nach der Antwort |

Bei einer falschen Antwort schickt der Player (wo `onAsk` gesetzt ist) eine Nachricht an Claude, die mit
`Quiz:` beginnt. Claude erklärt den Denkfehler dann mit `insert_steps` hinter dem Quiz-Schritt. Der
Player-Stand (`getState().quiz`) zeigt Frage, richtige und gewählte Antwort.

## Einschieben

`insertSteps("s2", [...])` (im Werkzeug: `insert_steps`) fügt Schritte hinter `s2` ein. Sie sehen das
Bild, wie es nach `s2` ist, und dürfen dessen IDs benutzen, bewegen und hervorheben. Im letzten
eingeschobenen Schritt wieder ausblenden, was nur für die Antwort da war, und zurücksetzen, was bewegt wurde:

```json
[
  { "id": "q1", "say": "Das Paket ist reiner Text.",
    "draw": [{ "type": "code", "id": "get-text", "x": 330, "y": 330, "text": "GET / HTTP/1.1", "highlightLines": [1] }] },
  { "id": "q2", "say": "Weiter geht's mit dem Paket.", "hide": ["get-text"] }
]
```

Danach holt der Player den Rest des unterbrochenen Satzes nach und macht weiter.

## Was bei Fehlern passiert

Nichts davon bricht die Erklärung ab. Alles steht als Warnung in der Konsole, und Claude bekommt die
Warnungen als Antwort des Werkzeugs, damit es nachbessern kann:

| Fehler | Folge |
|---|---|
| unbekannter Typ, fehlendes Pflichtfeld | Form wird übersprungen |
| Linie zeigt auf eine Form, die nicht im Bild ist | Linie wird übersprungen |
| Bewegung auf Unbekanntes, unbekanntes `do` | Bewegung wird übersprungen |
| Feld, das `change` nicht ändern kann | wird ignoriert |
| unlesbarer Term in `curve` | Kurve wird übersprungen |
| unbekanntes `icon` | Symbol wird übersprungen |
| Form ragt über den Rand, Texte überdecken sich | Hinweis an Claude, gezeichnet wird trotzdem |
| zu viele Schleifen gleichzeitig | die ältesten enden |
| `highlight` auf Unbekanntes | wird übersprungen |
| `hide` auf Unbekanntes | gar nichts, ist kein Fehler |
| doppelte Schritt-ID | wird umbenannt (`s2-2`) |
| `note` zu lang | wird gekürzt |
| unlesbare Formel | wird als Text gezeigt |
| kaputtes `quiz` (z. B. `answer` fehlt) | Quiz fällt weg, der Schritt bleibt |
| weniger als 4 Schritte | läuft trotzdem |
| mehr als 20 Schritte | der Rest entfällt |

## Anhang: das alte Format

Ältere Szenen (zum Beispiel gespeicherte Gespräche) beschreiben das Bild mit `show` statt `draw` und lassen
den Player das Layout berechnen. Der Player spielt sie weiter ab, Schritt für Schritt: Ein Schritt mit
`draw` oder `animate` kommt auf die Zeichenfläche, einer mit `show` in das alte Bild. Die Beispiele dazu
stehen in `packages/player/src/examples-classic.ts`, das Schema in `ClassicStepsSchema`.

### Elemente

```json
{ "type": "box",     "id": "browser", "label": "Browser", "group": "Dein Gerät", "icon": "browser", "tone": "good" }
{ "type": "arrow",   "id": "anfrage", "from": "browser", "to": "server", "label": "GET /" }
{ "type": "label",   "id": "hinweis", "text": "wartet", "near": "server" }
{ "type": "formula", "id": "satz",    "latex": "a^2 + b^2 = c^2" }
{ "type": "code",    "id": "c1", "lang": "python", "text": "x = 1\nprint(x)", "highlightLines": [2] }
{ "type": "table",   "id": "vgl", "columns": ["", "TCP", "UDP"],
  "rows": [["Verbindung", "wird aufgebaut", "keine"], ["Tempo", "langsamer", "schneller"]],
  "highlightRows": [2] }
{ "type": "sequence", "id": "hs", "participants": [{ "id": "c", "label": "Client" }, { "id": "s", "label": "Server" }],
  "messages": [{ "from": "c", "to": "s", "label": "SYN" }, { "from": "s", "to": "c", "label": "SYN-ACK", "reply": true }] }
{ "type": "plot",    "id": "g", "x": [-3, 3], "curves": [{ "fn": "x^2 - 2", "label": "f(x)" }],
  "points": [{ "x": 1.41, "label": "Nullstelle" }] }
```

- **box**: ein Baustein. `group` fasst Boxen in einem Rahmen mit diesem Titel zusammen.
- **arrow**: `from` und `to` sind IDs von Boxen oder Namen von Gruppen. Verschwindet eine Seite, verschwindet der Pfeil mit.
- **label**: kurzer Zusatz an einem anderen Element (Box, Pfeil, Formel, Code oder Gruppe).
- **formula**: LaTeX ohne Dollarzeichen, KaTeX-Umfang. Im JSON Backslashes verdoppeln: `"\\frac{1}{2}"`.
- **code**: kurzer Code oder Rohtext mit echten Zeilenumbrüchen.
- **table**: eine kleine Tabelle, nur wenn Zeilen und Spalten die Sache wirklich klarer machen (siehe unten).
- **sequence**: ein Sequenzdiagramm, Nachrichten zwischen Beteiligten in zeitlicher Reihenfolge (siehe unten).
- **plot**: ein Funktionsgraph mit Achsen, bis zu drei Kurven und markierten Punkten (siehe unten).

### Symbole und Farbtöne

Eine Box darf ein Symbol (`icon`) und einen Farbton (`tone`) haben. Beides ist optional und nur dann gut,
wenn es etwas sagt: Das Symbol macht ein Ding auf einen Blick erkennbar, der Ton bewertet es.

| Feld | Werte |
|---|---|
| `icon` | ein Name aus der festen Liste in `packages/player/src/icons.ts`, z. B. `server`, `datenbank`, `browser`, `person`, `gruppe`, `datei`, `ordner`, `schloss`, `schluessel`, `uhr`, `internet`, `cloud`, `handy`, `computer`, `zahnrad`, `code`, `idee`, `ok`, `fehler`, `warnung`, `geld`, `zelle`, `dna`, `atom`, `sonne`, `pflanze` … |
| `tone` | `good` (richtig, sicher), `bad` (falsch, Fehler), `warn` (Vorsicht, langsam), `info` (neutraler Hinweis) |

Die Formen stecken im Player (aus dem Lucide-Set, ISC-Lizenz), es wird nichts nachgeladen. Englische Namen
und Varianten (`database`, `user`, `schlüssel`, `rot`, `warning`) werden übersetzt, Unbekanntes fällt mit
Warnung weg und die Box bleibt. Eine hervorgehobene Box mit Ton behält ihre Farbe und bekommt den Rahmen der
Hervorhebung. Auch Beteiligte eines Sequenzdiagramms dürfen ein `icon` haben.

### Sequenzdiagramme

Für Protokolle und Abläufe, bei denen die Reihenfolge der Nachrichten die Sache ist: HTTP, TCP-Handshake,
Login, DNS. Die Beteiligten stehen oben nebeneinander, die Zeit läuft nach unten.

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `participants` | ja | 2 bis 5 Beteiligte `{ id, label, icon? }`, von links nach rechts |
| `messages` | ja | höchstens 10 Nachrichten `{ from, to, label, reply? }` in zeitlicher Reihenfolge |
| `highlightMessages` | nein | hervorgehobene Nachrichten, ab 1 gezählt |

`from` und `to` sind IDs der Beteiligten (die Beschriftung geht auch). `from` gleich `to` zeichnet eine
Schleife: etwas, das der Beteiligte bei sich selbst tut. `reply: true` zeichnet eine Antwort gestrichelt.

**Nachricht für Nachricht aufbauen.** Wie bei Tabellen: dasselbe Diagramm (gleiche `id`) in jedem Schritt mit
einer Nachricht mehr zeigen und die neue hervorheben. Nur die neue wächst vom Absender zum Empfänger.

### Funktionsgraphen

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `x` | ja | sichtbarer Bereich `[von, bis]` |
| `y` | nein | Bereich der y-Achse; ohne Angabe passend gewählt, Polstellen zählen nicht mit |
| `curves` | ja | 1 bis 3 Kurven `{ fn, label? }` |
| `points` | nein | höchstens 6 Punkte `{ x, y?, label?, curve? }`; ohne `y` liegt der Punkt auf der Kurve |

`fn` ist ein Term in `x`, z. B. `"x^2 - 2"`, `"2sin(x)"`, `"sqrt(x)"`, `"e^(-x)"`. Erlaubt sind Zahlen,
`x`, `pi`, `e`, `+ - * / ^`, Klammern und `sin cos tan sqrt abs ln log exp`; der Malpunkt darf fehlen
(`2x`). Der Player rechnet selbst, ohne `eval`: Alles andere ist kein gültiger Term. Neue Kurven zeichnen
sich sichtbar; für einen Vergleich denselben Graphen mit einer weiteren Kurve erneut zeigen.

### Tabellen

Für Vergleiche mehrerer Dinge nach denselben Merkmalen, Wertetabellen oder einen Zustand pro Durchlauf.
Für Abläufe, Beziehungen und Aufbau sind Boxen und Pfeile besser. Höchstens eine Tabelle zur Zeit im Bild.

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `columns` | ja | Kopfzeile, 2 bis 5 Überschriften. Die erste darf `""` sein, wenn darunter Zeilennamen stehen |
| `rows` | ja | 1 bis 8 Zeilen, jede mit so vielen Zellen wie Spalten. Zellen kurz: ein Wert oder ein paar Wörter |
| `highlightRows` | nein | hervorgehobene Zeilen, ab 1 gezählt, die Kopfzeile zählt nicht mit |
| `highlightColumns` | nein | hervorgehobene Spalten, ab 1 gezählt (samt Überschrift) |
| `highlightCells` | nein | einzelne Zellen als `[Zeile, Spalte]`, z. B. `[[2, 3]]` |

Die Hervorhebungen gelten wie bei `highlightLines`, bis die Tabelle neu gezeigt wird. `highlight` mit der
Tabellen-ID rahmt die ganze Tabelle ein. Pfeile und Labels dürfen auf eine Tabelle zeigen.

**Zeile für Zeile aufbauen.** Dieselbe Tabelle (gleiche `id`) in jedem Schritt mit einer Zeile mehr zeigen.
Nur die neue Zeile blendet ein, der Rest bleibt stehen. Das passt gut zu "Punkt für Punkt vergleichen".

Lange Zellen werden umbrochen (höchstens 3 Zeilen), zu breite Tabellen schmaler gemacht. Fehlende Zellen
werden leer ergänzt, überzählige Zellen, Spalten (ab der 6.) und Zeilen (ab der 9.) fallen mit Warnung weg.
Eine Zeile darf auch als Objekt mit den Spaltennamen als Schlüssel kommen.

### Drei Kniffe

**Ändern.** Eine sichtbare ID erneut zeigen, dann ändert sich das vorhandene Element:

```json
{ "id": "s4", "say": "Jetzt zählt die dritte Zeile.",
  "show": [{ "type": "code", "id": "c1", "lang": "python", "text": "...", "highlightLines": [3] }] }
```

**Reihen und Arrays.** Boxen in derselben Gruppe mit kurzen Beschriftungen (bis 8 Zeichen) stehen
nebeneinander, in der Reihenfolge, in der sie gezeigt wurden. Das gilt auch für Gruppen, an deren
Boxen nie ein Pfeil hängt. Pfeile zwischen Zellen werden zu Bögen darüber.

**Tauschen.** Beide Zellen im selben Schritt in der neuen Reihenfolge erneut zeigen. Sie wandern
sichtbar auf den Platz der jeweils anderen:

```json
{ "id": "s3", "say": "Die beiden tauschen ihre Plätze.",
  "show": [
    { "type": "box", "id": "z1", "label": "1", "group": "Liste" },
    { "type": "box", "id": "z5", "label": "5", "group": "Liste" }
  ],
  "highlight": ["z1", "z5"] }
```
