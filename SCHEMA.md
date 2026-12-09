# Das Szenen-Format

Eine Szene ist JSON. Claude schreibt es, der Player spielt es ab. Das Format ist absichtlich klein:
sechs Element-Typen, keine Koordinaten, keine Farben. Das Layout macht der Player.

Die verbindliche Fassung steht in `packages/player/src/schema.ts` (Zod). Was Claude als
Werkzeug-Schema sieht, wird daraus erzeugt, samt aller Beschreibungen und Beispiele.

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
| `show` | nein | Elemente, die neu erscheinen oder sich ändern (höchstens 8) |
| `hide` | nein | IDs, die verschwinden |
| `highlight` | nein | IDs, die in **diesem** Schritt hervorgehoben sind |
| `note` | nein | Merksatz unten im Bild, höchstens 60 Zeichen, gilt für **diesen** Schritt |

Das Bild baut sich auf: Was einmal gezeigt wurde, bleibt stehen, bis es mit `hide` verschwindet.

## Elemente

```json
{ "type": "box",     "id": "browser", "label": "Browser", "group": "Dein Gerät" }
{ "type": "arrow",   "id": "anfrage", "from": "browser", "to": "server", "label": "GET /" }
{ "type": "label",   "id": "hinweis", "text": "wartet", "near": "server" }
{ "type": "formula", "id": "satz",    "latex": "a^2 + b^2 = c^2" }
{ "type": "code",    "id": "c1", "lang": "python", "text": "x = 1\nprint(x)", "highlightLines": [2] }
{ "type": "table",   "id": "vgl", "columns": ["", "TCP", "UDP"],
  "rows": [["Verbindung", "wird aufgebaut", "keine"], ["Tempo", "langsamer", "schneller"]],
  "highlightRows": [2] }
```

- **box**: ein Baustein. `group` fasst Boxen in einem Rahmen mit diesem Titel zusammen.
- **arrow**: `from` und `to` sind IDs von Boxen oder Namen von Gruppen. Verschwindet eine Seite, verschwindet der Pfeil mit.
- **label**: kurzer Zusatz an einem anderen Element (Box, Pfeil, Formel, Code oder Gruppe).
- **formula**: LaTeX ohne Dollarzeichen, KaTeX-Umfang. Im JSON Backslashes verdoppeln: `"\\frac{1}{2}"`.
- **code**: kurzer Code oder Rohtext mit echten Zeilenumbrüchen.
- **table**: eine kleine Tabelle, nur wenn Zeilen und Spalten die Sache wirklich klarer machen (siehe unten).

## Tabellen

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

## Drei Kniffe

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

## Vollständiges Beispiel

```json
{
  "topic": "Wie ein HTTP-Request abläuft",
  "steps": [
    { "id": "s1", "say": "Links ist dein Browser, rechts der Server mit der Webseite.",
      "show": [{ "type": "box", "id": "browser", "label": "Browser" },
               { "type": "box", "id": "server", "label": "Server" }] },
    { "id": "s2", "say": "Der Browser schickt eine Anfrage los.",
      "show": [{ "type": "arrow", "id": "anfrage", "from": "browser", "to": "server", "label": "GET /index.html" }],
      "highlight": ["anfrage"] },
    { "id": "s3", "say": "Der Server sucht die Seite heraus.",
      "show": [{ "type": "label", "id": "sucht", "text": "sucht index.html", "near": "server" }],
      "highlight": ["server"] },
    { "id": "s4", "say": "Und schon kommt die Antwort zurück.",
      "hide": ["anfrage", "sucht"],
      "show": [{ "type": "arrow", "id": "antwort", "from": "server", "to": "browser", "label": "200 OK" }],
      "highlight": ["antwort"], "note": "200 = alles in Ordnung" }
  ]
}
```

## Einschieben

`insertSteps("s2", [...])` (im Werkzeug: `insert_steps`) fügt Schritte hinter `s2` ein. Sie sehen das
Bild, wie es nach `s2` ist, und dürfen dessen IDs benutzen. Im letzten eingeschobenen Schritt wieder
ausblenden, was nur für die Antwort da war:

```json
[
  { "id": "q1", "say": "Get heißt holen.",
    "show": [{ "type": "label", "id": "erkl", "text": "GET = hol mir das", "near": "anfrage" }] },
  { "id": "q2", "say": "Zurück zur Anfrage.", "hide": ["erkl"] }
]
```

Danach holt der Player den Rest des unterbrochenen Satzes nach und macht weiter.

## Was bei Fehlern passiert

Nichts davon bricht die Erklärung ab, alles steht als Warnung in der Konsole:

| Fehler | Folge |
|---|---|
| unbekannter Typ, fehlendes Pflichtfeld | Element wird übersprungen |
| `from`, `to` oder `near` zeigt ins Leere | Element wird übersprungen |
| `highlight` auf Unbekanntes | wird übersprungen |
| `hide` auf Unbekanntes | gar nichts, ist kein Fehler |
| doppelte Schritt-ID | wird umbenannt (`s2-2`) |
| `note` zu lang | wird gekürzt |
| unlesbare Formel | wird als Text gezeigt |
| Tabelle ohne `columns` oder `rows` | Tabelle wird übersprungen |
| Tabellenzeile zu kurz oder zu lang | wird leer aufgefüllt bzw. gekürzt |
| Hervorhebung außerhalb der Tabelle | wird übersprungen |
| weniger als 4 Schritte | läuft trotzdem |
| mehr als 20 Schritte | der Rest entfällt |
