# Lernbegleiter

Ein KI-Lernbegleiter: Du sagst "Erklär mir, wie ein HTTP-Request abläuft", und ein Player zeichnet es und
spricht dabei. Du kannst jederzeit dazwischenfragen. Claude schiebt die Antwort genau an dieser Stelle ein,
danach geht es weiter.

Es gibt ihn auf drei Wegen:

- **Als Desktop-App (empfohlen).** Ein eigenes Fenster mit Chat und Player. Claude läuft im Hintergrund über
  Claude Code mit deinem bestehenden Claude-Abo, so wie Craft Anything Claude nutzt. Hier funktionieren alle
  drei Stimmen.
- **Als Web-Version.** Genau dieselbe Oberfläche und derselbe Claude im Hintergrund, nur im Browser statt im
  eigenen Fenster (`npm run web`).
- **Als MCP App direkt im Claude-Chat.** Dort ist nur die Systemstimme möglich, weil die Sandbox des Chats
  die anderen Stimmen sperrt.

Erklärt wird auf einer freien Zeichenfläche: Claude zeichnet Formen, Symbole, Formeln, Code,
Koordinatensysteme und Kurven an Koordinaten und lässt sie sich bewegen, genau zum gesprochenen Satz.
Pakete wandern über Leitungen, Zahlen tauschen beim Sortieren die Plätze, Parabeln verformen sich, Pendel
schwingen. So passt das Bild zu jedem Fach: Informatik, Mathe, Naturwissenschaften, Netzwerke und Systeme.

Claude schreibt das Skript selbst. Der Server nimmt nur JSON an: kein API-Key, keine Datenbank, keine
Kosten. Mit der Systemstimme (Vorgabe) macht der Player keine einzige Netzwerkanfrage. Wer will, wählt
Thorsten (kostenlos, lädt einmalig ein Modell) oder ElevenLabs (mit dem eigenen, kostenpflichtigen Konto).

## Desktop-App

### Was du brauchst

- **Claude Code**, installiert und einmal angemeldet: im Terminal `claude` eingeben und mit deinem
  Claude-Konto anmelden. Ein API-Schlüssel ist nicht nötig, es zählt dein Abo.
- Zum Selbstbauen: Node 20 oder neuer.

### Starten

```bash
npm install
npm run build
npm run desktop              # startet die App aus dem Projekt heraus
npm run desktop:package      # baut ein eigenständiges Programm in release/
```

Nach `npm run desktop:package` liegt unter Windows `release/Lernbegleiter-win32-x64/Lernbegleiter.exe`
bereit (der ganze Ordner gehört dazu, etwa 360 MB). Das Programm ist nicht signiert, Windows fragt beim
ersten Start deshalb womöglich nach.

Für ein anderes System gibst du es an, zum Beispiel für den Mac (Apple-Chip bzw. Intel):

```bash
cd packages/desktop
node scripts/package.mjs --platform=darwin --arch=arm64
node scripts/package.mjs --platform=darwin --arch=x64
sh scripts/sign-mac.sh ../../release/Lernbegleiter-darwin-arm64/Lernbegleiter.app
```

Die Mac-App muss danach ad hoc signiert werden (`scripts/sign-mac.sh`), sonst startet sie auf Macs mit
Apple-Chip nicht. Auf dem Mac nimmt das Skript `codesign`, unter Linux `rcodesign`
(`cargo install apple-codesign`). Packen mit `zip -ry`, damit die Verknüpfungen in der App erhalten bleiben.
Ohne Apple-Entwicklerkonto ist die App nicht beglaubigt: Beim ersten Öffnen meldet macOS, dass es die App
nicht prüfen kann. Dann unter Systemeinstellungen › Datenschutz & Sicherheit „Dennoch öffnen“ wählen.
Die App braucht macOS 13 oder neuer.

### So funktioniert sie

```
Fenster (Chat + Player)  <->  Hauptprozess  <->  Claude Code (im Hintergrund, dein Abo)
                                   |                       |
                                   +-- Lernbegleiter-Werkzeuge (nur auf 127.0.0.1, mit Kennwort)
```

- Die App startet Claude Code mit `claude -p` im stream-json-Modus. Claude bekommt **nur** die drei Werkzeuge
  des Lernbegleiters: keine Dateien, keine Befehle, kein Internet, keine anderen MCP-Server
  (`--tools ""`, `--strict-mcp-config`, `--permission-mode dontAsk`). Es arbeitet in einem leeren eigenen
  Ordner und mit einer eigenen Anweisung als Lehrer (`packages/desktop/src/main/prompt.ts`).
- Die Werkzeuge sind dieselben wie in der MCP App, mit derselben Prüfung der Szenen. Sie laufen in der App
  selbst und sind nur für dieses Claude erreichbar (127.0.0.1, zufälliges Kennwort je Start).
- Fragst du während einer Erklärung nach, hält der Player an. Die App hängt deiner Frage an, wo der Player
  steht, und Claude schiebt die Antwort mit `insert_steps` genau dort ein.
- **Dateien anhängen**: Büroklammer neben dem Eingabefeld, Datei auf den Chat ziehen oder ein Bild einfügen.
  Möglich sind PDF, Fotos (PNG, JPG, GIF, WebP), Word (.docx, nur der Text) und Textdateien, bis zu 5 Dateien
  und 20 MB je Nachricht. Mit einer alten Klausur gibt Claude erst einen Überblick und geht sie dann Aufgabe für
  Aufgabe mit dir durch. Claude bekommt die Dateien direkt in der Nachricht (es hat keinen Zugriff auf deine
  Festplatte). Große Fotos werden vorher verkleinert. Im Verlauf bleiben nur die Dateinamen, nicht der Inhalt.
- Fehlt Claude Code oder ist es nicht angemeldet, führt die Hilfe im Chat zu **Einstellungen > Verbindungen**
  (Zahnrad oben rechts). Siehe unten.
- Stimmen: Systemstimme, Thorsten und ElevenLabs funktionieren alle, die Erklärung spricht sofort los.
  Der Regler neben dem Lautsprecher stellt die Lautstärke stufenlos (wird gemerkt). Thorsten und ElevenLabs
  werden sofort leiser oder lauter; die Systemstimme beginnt dafür den laufenden Satz neu.
- **Gespräche werden gespeichert**, je Gespräch eine JSON-Datei im Datenordner der App
  (unter Windows `%APPDATA%\Lernbegleiter\chats`). Nach einem Neustart ist das letzte Gespräch wieder da,
  die letzte Erklärung liegt startbereit im Player. Über "Verlauf" öffnest oder löschst du frühere Gespräche.
  Claude setzt ein Gespräch mit `--resume` fort; kennt Claude Code die Sitzung nicht mehr, bekommt Claude
  den Verlauf als Erinnerung mit der nächsten Frage.
- Mit `LERNBEGLEITER_MODEL=sonnet` (oder einem anderen Modellnamen) wählst du das Claude-Modell.

Gemessen mit dem echten Claude Code: Eine Erklärung mit 4 Schritten lief nach 9 Sekunden, eine Nachfrage
war nach 11 Sekunden als 3 Schritte eingeschoben.

### Einstellungen > Verbindungen

Hier steht, ob Claude Code bereit ist (Wird gesucht / Nicht installiert / Nicht angemeldet / Bereit / Fehler),
mit Version und Pfad. Gilt für Desktop-App und Web-Version gleich (`src/main/connections.ts`, `src/main/locate.ts`).

- **Suche.** Genommen wird der erste Treffer, bei dem `claude --version` klappt: (a) der gespeicherte Pfad,
  (b) PATH (`where.exe claude` bzw. `which claude`), (c) unter Windows PATH frisch aus der Registry (Benutzer
  und System), weil die laufende App Änderungen sonst nicht mitbekommt, (d) bekannte Orte
  (`%USERPROFILE%\.local\bin\claude.exe`, `%LOCALAPPDATA%\Microsoft\WinGet\Links\claude.exe`,
  `%APPDATA%\npm\claude.cmd`; `~/.local/bin/claude`, `/opt/homebrew/bin/claude`, `/usr/local/bin/claude`).
  Der volle Pfad wird gespeichert (`settings.json` im Datenordner), Claude Code startet nur noch darüber.
  Gibt es den gespeicherten Pfad nicht mehr, sucht die App weiter und sagt das.
- **npm-Starter (`claude.cmd`)** startet die App über das Skript bzw. Programm dahinter, nicht über die
  Kommandozeile. Nur wenn das nicht geht, über `cmd.exe`, und dann nur mit Argumenten ohne Sonderzeichen.
- **Installieren**, wenn nichts gefunden wurde: Die App zeigt den Befehl und startet ihn erst nach Rückfrage,
  mit Live-Ausgabe. Nur offizielle Quellen: `irm https://claude.ai/install.ps1 | iex` (oder
  `winget install Anthropic.ClaudeCode`) unter Windows, `curl -fsSL https://claude.ai/install.sh | bash`
  sonst. Danach sucht die App von selbst neu, ohne Neustart.
- **Zum PATH hinzufügen**, wenn Claude Code gefunden wurde, ein neues Terminal es aber nicht fände. Unter
  Windows nur der Benutzer-PATH, angehängt, ohne Duplikate, nicht über `setx`. Unter macOS/Linux eine Zeile in
  der Startdatei der Shell (`.zshrc`, `.bashrc` bzw. `.bash_profile`, sonst `.profile`).
- **Anmelden** startet `claude auth login`, mit Live-Ausgabe, einem Knopf für die Anmeldeseite und einem Feld,
  falls Claude Code nach einem Code fragt. Geprüft wird mit `claude auth status` (Exit-Code 0 = angemeldet).
  Die App liest und speichert keine Anmeldedaten.
- **Eigener API-Schlüssel** als Alternative: verschlüsselt gespeichert (Desktop-App: Schlüsselbund des Systems;
  Web-Version: AES-GCM mit einem Schlüssel in einer eigenen Datei), nur maskiert angezeigt, löschbar. Claude Code
  bekommt ihn als `ANTHROPIC_API_KEY`; es wird also trotzdem gebraucht. Aktiv wird er nur, wenn du ihn als
  Verbindung wählst, denn er kostet extra. Mit dem Abo gibt die App einen `ANTHROPIC_API_KEY` aus deiner
  Umgebung bewusst **nicht** an Claude Code weiter, damit nicht unbemerkt darüber abgerechnet wird.

### Tests der Desktop-App

| Befehl | Wirkung |
|---|---|
| `npm run test:desktop` | ganzer Ablauf im echten Fenster, mit nachgestelltem Claude (kostet nichts) |
| `node packages/desktop/test/desktop.mjs --echt` | derselbe Ablauf mit deinem echten Claude Code (verbraucht etwas Kontingent) |
| `node packages/desktop/test/desktop.mjs --thorsten` | prüft zusätzlich die Stimme Thorsten in der App |
| `node packages/desktop/test/desktop.mjs --programm` | prüft das verpackte Programm |

## Web-Version

Dieselbe Oberfläche wie die Desktop-App, im Browser: Chat links, Player rechts, Verlauf, Neues Gespräch,
Lautstärkeregler, Tempo, Stimmenwahl, hell/dunkel nach dem System.

```bash
npm install
npm run build
npm run web                  # startet den Lernbegleiter und öffnet http://127.0.0.1:3402
npm run web -- --port=3410   # anderer Port; --no-open öffnet keinen Browser
```

- **Ein Kern, zwei Fenster.** Claude im Hintergrund, die Werkzeuge und die Gespräche stecken in
  `packages/desktop/src/main/core.ts` und sind für beide dieselben. Auch das Fenster (`src/renderer`) ist
  dasselbe: In der Desktop-App spricht es über die Electron-Brücke (`preload.ts`), im Browser über HTTP
  (`src/renderer/web-api.ts` und `src/web/server.ts`).
- **Dieselben Gespräche.** Die Web-Version speichert in denselben Ordner wie die Desktop-App
  (unter Windows `%APPDATA%\Lernbegleiter\chats`). Was du in der App angefangen hast, findest du im Browser
  unter "Verlauf" und umgekehrt.
- **Nur auf deinem Rechner.** Der Server lauscht nur auf 127.0.0.1 und nimmt Aufrufe nur von der eigenen
  Seite an (eigener Hostname, eigener Origin, eigener Header). Andere Webseiten können ihn nicht bedienen.

Was im Browser anders ist als in der App:

- **Die Seite braucht den laufenden Server.** Als reine Datei oder auf einem fremden Webserver gibt es kein
  Claude; die Seite sagt dann "Keine Verbindung zum Lernbegleiter", die Beispiele laufen trotzdem.
  Wird der Server beendet, steht dort dasselbe, "Erneut versuchen" lädt neu.
- **Ton erst nach dem ersten Klick oder Tastendruck.** Browser lassen Seiten nicht von selbst sprechen. Wer
  eine Frage tippt, hat das schon erledigt; nur nach dem Neuladen braucht es einmal den Start-Knopf (wie in
  der App, dort spielt die letzte Erklärung nach dem Start auch nicht von selbst).
- Links öffnen in einem neuen Tab statt im Standardbrowser.

Test: `npm run test:web` (ganzer Ablauf im Browser, mit nachgestelltem Claude, braucht Chrome oder Edge).

## MCP App im Claude-Chat

Voraussetzung: Node 20 oder neuer.

```bash
npm install
npm run build
```

| Befehl | Wirkung |
|---|---|
| `npm run dev:player` | Player als Webseite, mit JSON-Editor und Beispielen |
| `npm start` | MCP-Server auf `http://127.0.0.1:3400/mcp` |
| `npm run start:phase0` | nur der Ton-Test (Werkzeug `audio_check`) |
| `npm test` | Tests für Validator, Einschieben und Server |
| `npm run test:e2e` | ganze Kette im Browser, stumm (braucht Chrome oder Edge) |
| `node packages/player/test/visual.mjs` | prüft, dass nichts überlappt |
| `node packages/player/test/behavior.mjs` | prüft Start, Pause, Unterbrechen, Tasten |
| `node packages/player/test/thorsten.mjs` | prüft die Stimme Thorsten (lädt etwa 90 MB) |
| `node packages/player/test/elevenlabs.mjs` | prüft ElevenLabs mit nachgestellten Antworten (kostet nichts) |

Nach `npm run build` liegt die Testseite auch fertig in `dist/` und läuft auf jedem Webserver.

**Ohne Claude ausprobieren:** `npm start` und daneben `node packages/server/test-host/serve.mjs`, dann
`http://127.0.0.1:3401` öffnen. Das ist ein kleiner Chat-Simulator, in dem du die Werkzeuge selbst aufrufst.

## In Claude einbinden

### Claude Desktop (lokal, am einfachsten)

Einstellungen > Entwickler > Konfiguration bearbeiten. Pfad anpassen, danach Claude neu starten:

```json
{
  "mcpServers": {
    "lernbegleiter": {
      "command": "node",
      "args": ["C:\\Pfad\\zum\\Ordner\\packages\\server\\dist\\main.js", "--stdio"]
    }
  }
}
```

### Claude im Browser

Claude erreicht deinen Rechner nicht direkt, du brauchst eine öffentliche https-Adresse, zum Beispiel
über einen Tunnel:

```bash
cloudflared tunnel --url http://127.0.0.1:3400     # zeigt z. B. https://abc.trycloudflare.com
# Server mit diesem Namen starten (PowerShell):
$env:ALLOWED_HOSTS = "abc.trycloudflare.com"; npm start
```

Dann in Claude unter Einstellungen > Connectors einen eigenen Connector mit
`https://abc.trycloudflare.com/mcp` anlegen. Der Server hat keine Anmeldung: Wer die Adresse kennt, kann
ihn benutzen. Tunnel also nur so lange offen lassen, wie du ihn brauchst.

### Zuerst prüfen: hörst du etwas?

Starte einmal mit `--phase0` statt `--stdio` (bzw. beidem zusammen: `["...main.js", "--stdio", "--phase0"]`),
bitte Claude "Teste den Ton" und drücke auf "Vorlesen".

## So läuft eine Unterbrechung

1. Du fragst im Chat, per Sprache oder über "Frage stellen".
2. Claude ruft `get_player_state` auf. Der Player hält an und meldet Schritt, Satz und Bildinhalt.
3. Claude ruft `insert_steps` auf. Der Player springt zur Antwort.
4. Danach holt er den unterbrochenen Satz nach und macht weiter.

Der Player fragt dafür über die postMessage-Brücke des Hosts nach neuen Schritten
(`poll_player_commands`, nur für das Widget sichtbar).

| Werkzeug | wer | wofür |
|---|---|---|
| `show_explanation(topic, steps)` | Claude | zeigt den Player |
| `insert_steps(afterStepId, steps, playerId?)` | Claude | schiebt Schritte ein |
| `get_player_state(playerId?)` | Claude | wo steht der Player, was ist zu sehen |
| `report_player_state`, `poll_player_commands` | Widget | Rückmeldung und Abholen |

`playerId` kommt aus `show_explanation`. Sie ist eine Ergänzung zum ursprünglichen Entwurf, damit auf einem
gemeinsam genutzten Server nie der Player eines anderen Menschen gemeint ist.

## Eine Szene von Hand schreiben

Siehe [SCHEMA.md](SCHEMA.md). Am schnellsten: `npm run dev:player`, unten "Szene als JSON bearbeiten"
aufklappen, ändern, "Szene laden".

## Den Player woanders einsetzen

`packages/player` ist ein eigenständiges Paket und kennt MCP nicht:

```ts
import { ExplanationPlayer } from "@lernbegleiter/player";

const player = new ExplanationPlayer(document.getElementById("hier")!, {
  onAsk: async (frage, stand) => ({ ok: true, message: "Danke!" }),
});
player.playScene(szene);                 // zeigt den Start-Knopf
player.insertSteps("s2", neueSchritte);
player.pause(); player.resume(); player.next(); player.prev(); player.seekTo("s3");
player.getState();
```

## Drei Stimmen

Unten im Player wählst du die Stimme. Die Wahl merkt sich der Browser.

| | Systemstimme (Vorgabe) | Thorsten | ElevenLabs |
|---|---|---|---|
| Woher | die Stimmen deines Geräts | Piper-Modell `de_DE-thorsten-medium` über `@diffusionstudio/vits-web` | ElevenLabs, mit deinem eigenen Konto |
| Kosten | keine | keine | über dein ElevenLabs-Konto, pro Zeichen |
| Start | sofort | beim ersten Mal etwa 90 MB laden (Fortschrittsbalken), danach aus IndexedDB in 1-2 Sekunden | sofort, nach einmaligem Einrichten |
| Netzwerk | keins | beim ersten Laden: cdn.jsdelivr.net, cdnjs.cloudflare.com, huggingface.co (und *.hf.co) | jeder Satz an api.elevenlabs.io |
| Im Chat-Fenster (laut Spezifikation) | geht | gesperrt, Rückfall auf die Systemstimme | geht |

### ElevenLabs einrichten

In der Desktop-App und der Web-Version: **Einstellungen > Stimme** (Zahnrad oben rechts). Wählst du im Player
"ElevenLabs", ohne es eingerichtet zu haben, oder klickst du dort auf das Zahnrad, öffnen sich die Einstellungen
an dieser Stelle. In der MCP App im Chat und auf der Testseite gibt es keine Einstellungen; dort wähle
"ElevenLabs" in der Stimmenwahl, und es erscheint dasselbe Formular im Player. Das Formular: API-Schlüssel eintragen (bei
ElevenLabs unter Developers > API Keys), Stimme und Qualität wählen, "Speichern und testen". Der Test
spricht einmal "Hallo." und kostet dafür ein paar Zeichen. Über das Zahnrad neben der Stimmenwahl lässt
sich das später ändern oder der Schlüssel löschen. "Meine Stimmen laden" holt die Stimmen deines Kontos.

So ist es gebaut:

- **Jeder Nutzer nutzt seinen eigenen Schlüssel.** Er liegt nur im Browser (localStorage) und geht direkt
  an ElevenLabs. Server und Claude sehen ihn nie, der Server bleibt ohne jede API-Anbindung. Das ist geprüft.
- **Sparsam.** Vorab erzeugt werden nur die nächsten zwei Sätze. Beim Öffnen wird nicht erneut getestet.
  "Schneller und günstiger" nutzt Flash v2.5, das pro Zeichen weniger Guthaben kostet.
- **Ist das Guthaben aufgebraucht oder der Schlüssel ungültig,** spricht sofort die Systemstimme weiter,
  und der Player sagt einmal, warum.
- Wer den Schlüssel eingibt, sollte wissen: Jedes Programm, das im selben Browser-Bereich läuft, könnte ihn
  lesen. Im Chat ist das nur dieser Player. Auf einer eigenen Webseite gilt das für alle Skripte dieser Seite.

Die Systemstimme nimmt bevorzugt Stimmen mit "Natural" im Namen (erst solche auf dem Gerät, dann
Online-Stimmen wie in Edge), dann andere Stimmen auf dem Gerät und die Standardstimme des Systems nur
als letzten Ausweg. Andere Online-Stimmen nimmt sie nie.

Kann Thorsten oder ElevenLabs nicht laden oder fällt die Stimme beim Sprechen aus, spricht automatisch wieder die Systemstimme,
und der Player sagt das einmal.

**Wichtig für Claude:** Die Sandbox, die die Spezifikation für Chat-Fenster vorschreibt, verbietet
WebAssembly und Worker aus `blob:`-Adressen. Beides braucht Thorsten. Im Chat-Simulator (der sich genau
an die Spezifikation hält) fällt Thorsten deshalb sofort auf die Systemstimme zurück, ohne etwas zu laden.
Ob Claude selbst großzügiger ist, ist nicht geprüft. ElevenLabs braucht beides nicht und funktioniert im
Chat-Simulator. Auf einer eigenen Webseite ohne solche Regeln
(wie `npm run dev:player` oder `dist/`) funktioniert Thorsten. Der Server meldet die nötigen Adressen
trotzdem an (`_meta.ui.csp`), damit es klappt, sobald ein Host es erlaubt.

## Entscheidungen, die man kennen sollte

- **ext-apps 1.7 statt 2.x.** Version 2 setzt andere Pakete als `@modelcontextprotocol/sdk` voraus. Laut
  offizieller Anleitung ist das Protokoll zwischen beiden unverändert.
- **Online-Stimmen nur, wenn sie "Natural" heißen.** Andere Online-Stimmen würden den Text ohne Gewinn
  ins Netz schicken. Fehlt eine deutsche Stimme, läuft die Erklärung stumm mit Untertiteln und sagt das
  einmal. Unter Windows lässt sich eine Stimme unter Einstellungen > Zeit und Sprache > Sprachausgabe nachinstallieren.
  Auf dem Mac unter Systemeinstellungen > Bedienungshilfen > Gesprochene Inhalte > Systemstimme.
- **Thorsten im Detail.** vits-web würde für jeden Satz das 63-MB-Modell neu einlesen und im Origin Private
  File System speichern. Der Player lenkt diesen Speicher auf IndexedDB um und hält das Modell nach dem
  ersten Satz im Speicher. Die nächsten Sätze rechnet er schon, während der aktuelle läuft.
- **Freie Zeichenfläche statt Layout-Automatik.** Claude plant das Bild selbst auf 960 × 540 Punkten. Der
  Player prüft jede Szene (ragt etwas hinaus, überdecken sich Texte, zeigt eine Bewegung ins Leere) und
  meldet das an Claude zurück. Ältere Szenen im Boxen-und-Pfeile-Format spielt er weiter ab.
- **Bewegungen mit GSAP, ein Zustand.** Jede Bewegung ändert nur Werte einer Form, ein einziger Durchgang
  zeichnet daraus das SVG. Darum folgen Linien ihren Formen, Punkte ihren Kurven, und Schleifen laufen über
  Schrittwechsel weiter.
- **Formeln als MathML.** KaTeX braucht sonst Schriftdateien, die Claudes Sandbox sperrt.
- **Pause ist satzgenau.** Beim Weiterspielen beginnt der angehaltene Satz von vorn, das klappt in allen Browsern.
- **Links nach rechts ist der Normalfall.** Würde es in einem schmalen Fenster unlesbar klein, läuft der Graph nach unten.
- **Offene Player liegen im Arbeitsspeicher.** Nach einem Neustart meldet sich ein offener Player selbst wieder an.

## Noch nicht geprüft

Getestet ist die ganze Kette in Chrome unter Windows mit einem spezifikationstreuen Test-Host, stumm.
Thorsten ist auf der Testseite in Chrome geprüft (Laden, IndexedDB, Sprechen, Rückfall).
Die Desktop-App ist unter Windows mit Electron 45 geprüft, auch einmal mit dem echten Claude Code; auf dem
Mac ist sie gebaut (aus Linux, ad hoc signiert), aber noch nicht auf einem echten Mac getestet. Für die MCP App im Chat ist **nicht** getestet, weil dafür
dein Claude-Konto im Chat nötig ist: das Erscheinungsbild und der Ton in Claude
selbst, ob Claude Thorsten zulässt, ein echter ElevenLabs-Schlüssel mit Guthaben (getestet sind nur ein
falscher Schlüssel gegen den echten Dienst und nachgestellte Antworten), der Voice-Modus bei offenem Player, Safari, Firefox und Mobilgeräte.
